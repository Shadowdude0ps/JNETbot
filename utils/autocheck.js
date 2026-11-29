// Automatic background checks. Core rule: EACH PERSON IS CHECKED ONCE (see checked.js).
// Triggers: member joined · nickname set/changed · first message · startup sweep of current members.
// The Roblox account comes from a link (JointNet / manual) or a clear nickname. Reports go to the server's 'checks' destination.
const roblox = require('./roblox');
const links = require('./links');
const checked = require('./checked');
const presence = require('./presence');
const sc = require('./serverConfig');
const { parse } = require('./nickname');
const { buildReport } = require('./report');
const { deliver } = require('./deliver');
const { esc } = require('./text');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const NO_ACCOUNT_MS = 6 * 3600e3;  // a nickname that matches no Roblox user: don't ask again for 6h (a new nickname resets it)
const API_DOWN_MS = 10 * 60e3;     // Roblox didn't answer / data incomplete: try again in 10 min

const skipUntil = new Map();       // `${discordId}|${nickname}` → timestamp
const inflight = new Set();
const queued = new Set();
const hi = [], lo = [];            // joins/nicknames/messages first, startup sweep after
let draining = false;

const negKey = m => `${m.id}|${m.nickname ?? ''}`;
const isSkipped = m => (skipUntil.get(negKey(m)) ?? 0) > Date.now();
function setSkip(m, ms) { if (skipUntil.size > 20000) skipUntil.clear(); skipUntil.set(negKey(m), Date.now() + ms); }

/** Which Roblox account do we have for this member? Links beat nicknames; automatic checks need a HIGH-confidence nickname. */
function pickRoblox(member, { allowLow = false } = {}) {
  const link = links.get(member.id);
  if (link) return { id: link.robloxId, name: link.robloxName, source: link.source ?? 'jointnet' };
  const p = parse(member.nickname);
  if (p && (p.confidence === 'high' || allowLow)) return { id: p.id, name: p.name, source: 'nickname', parsed: p };
  return null;
}

async function resolveRbx(pick) {
  let rbx = pick.id ? await roblox.getUserById(pick.id) : null;
  if (!rbx && pick.name) { const hit = await roblox.getUserByName(pick.name); rbx = hit ? await roblox.getUserById(hit.Id) : null; }
  return rbx;
}

/**
 * Check one member, once. → 'checked' | 'duplicate' | 'no-account' | 'unavailable' | 'skipped'
 */
async function checkNew(member, conf, { reason = 'join' } = {}) {
  if (!member || member.user?.bot || !conf?.target('checks')) return 'skipped';
  const id = member.id, guild = member.guild;
  presence.seen(guild, id);
  if (checked.has(id) || inflight.has(id) || isSkipped(member)) return 'skipped';
  const pick = pickRoblox(member);
  if (!pick) return 'skipped';

  inflight.add(id);
  try {
    const rbx = await resolveRbx(pick);
    if (!rbx) { setSkip(member, NO_ACCOUNT_MS); return 'no-account'; }

    if (checked.hasRoblox(rbx.Id)) { // this Roblox account was already checked (under another Discord user or by hand)
      checked.mark({ discordId: id, robloxId: rbx.Id, severity: null, guildId: guild.id, via: 'duplicate' });
      return 'duplicate';
    }

    const notes = [`🔎 Auto-check (${reason}) in **${esc(guild.name)}**${conf.country ? ` · ${conf.country.name}` : ''}\nDiscord: ${esc(member.user.tag)} (\`${id}\`)`];
    notes.push(pick.source === 'nickname'
      ? `🏷️ Roblox account taken from nickname \`${esc(member.nickname)}\`. *Anyone can set a nickname, so this is a lead, not proof.*`
      : `🔗 Roblox account from a ${pick.source} link.`);
    const else_ = presence.elsewhere(id, guild.id).map(g => {
      const info = sc.describe(g.guildId);
      return `**${esc(g.name)}**${info?.country ? ` (${info.country})` : ''}`;
    });
    if (else_.length) notes.push(`👁️ Also seen in: ${else_.join(', ')}`);

    const { embed, severity, incomplete } = await buildReport(rbx, { discordId: id, extraNotes: notes, flaggedGroupIds: conf.flaggedGroupIds });
    if (incomplete) { setSkip(member, API_DOWN_MS); return 'unavailable'; } // never record a half-finished check as "done"

    const post = conf.scan.post;
    if (post === 'all' || (post === 'flagged' && severity !== 'green') || (post === 'red' && severity === 'red')) {
      embed.setAuthor({ name: `Background check · ${conf.country?.name ?? guild.name} · ${reason}` });
      await deliver(guild, conf, ['checks', 'joins'], embed);
    }
    if (pick.source === 'nickname') links.set(id, { robloxId: rbx.Id, robloxName: rbx.Username, source: 'nickname' });
    checked.mark({ discordId: id, robloxId: rbx.Id, severity, guildId: guild.id, via: reason });
    return 'checked';
  } catch (err) {
    if (err instanceof roblox.RobloxUnavailable) { setSkip(member, API_DOWN_MS); return 'unavailable'; }
    throw err;
  } finally { inflight.delete(id); }
}

const canCheck = (member, conf) =>
  !member.user?.bot && !checked.has(member.id) && !queued.has(member.id) && !inflight.has(member.id) &&
  !isSkipped(member) && Boolean(conf.target('checks')) && Boolean(pickRoblox(member));

/** Queue a check if this person is new to us. Cheap to call on every event. → true if queued */
function maybeCheck(member, conf, reason, { low = false } = {}) {
  if (!member || !conf || !canCheck(member, conf)) return false;
  queued.add(member.id);
  (low ? lo : hi).push({ member, conf, reason });
  drain();
  return true;
}

async function drain() {
  if (draining) return;
  draining = true;
  try {
    while (hi.length || lo.length) {
      const job = hi.shift() ?? lo.shift();
      queued.delete(job.member.id);
      let result = 'skipped';
      try { result = await checkNew(job.member, job.conf, { reason: job.reason }); }
      catch (err) { console.error('❌ auto-check:', err.message); }
      if (result !== 'skipped') await sleep(job.conf.scan.delayMs ?? 4000);
    }
  } finally { draining = false; }
}

/** Startup: record who is in the server and queue everyone who was never checked. */
async function sweep(guild, conf) {
  if (!conf.scan.existingMembers) return 0;
  if (guild.memberCount > (conf.scan.maxMembers ?? 20000)) { console.warn(`🔎 ${guild.name}: ${guild.memberCount} members is over scan.maxMembers, skipping the sweep.`); return 0; }
  const members = await guild.members.fetch().catch(err => { console.error(`❌ sweep fetch (${guild.name}): ${err.message}`); return null; });
  if (!members) return 0;
  let n = 0;
  for (const m of members.values()) {
    if (m.user.bot) continue;
    presence.seen(guild, m.id);
    if (maybeCheck(m, conf, 'sweep', { low: true })) n++;
  }
  console.log(`🔎 ${guild.name}: ${members.size} members, ${n} new to check.`);
  return n;
}

async function startSweeps(client, role) {
  for (const guild of client.guilds.cache.values()) {
    const conf = sc.forGuild(guild.id, role);
    if (!conf) continue;
    presence.rememberGuild(guild);
    try { await sweep(guild, conf); } catch (err) { console.error(`❌ sweep (${guild.name}): ${err.message}`); }
  }
}

/** /nick-check: staff-requested, ignores "already checked", accepts low-confidence guesses, records the result. */
async function manual(member) {
  const parsed = parse(member.nickname);
  if (!parsed) return null;
  const rbx = await resolveRbx({ id: parsed.id, name: parsed.name });
  if (!rbx) return { parsed, rbx: null };
  links.set(member.id, { robloxId: rbx.Id, robloxName: rbx.Username, source: 'nickname' });
  const conf = sc.forGuild(member.guild.id, 'any');
  const notes = [`🏷️ Found from nickname in **${esc(member.guild.name)}**: \`${esc(member.nickname)}\`${parsed.confidence === 'low' ? ' (guessed from several words)' : ''}\nDiscord: ${esc(member.user.tag)} (\`${member.id}\`)\n*Anyone can set a nickname, so this is a lead, not proof.*`];
  const { embed, severity } = await buildReport(rbx, { discordId: member.id, extraNotes: notes, flaggedGroupIds: conf?.flaggedGroupIds ?? sc.defaultFlaggedGroupIds() });
  checked.mark({ discordId: member.id, robloxId: rbx.Id, severity, guildId: member.guild.id, via: 'manual' });
  return { parsed, rbx, embed, severity };
}

module.exports = { maybeCheck, checkNew, sweep, startSweeps, manual, pickRoblox };
