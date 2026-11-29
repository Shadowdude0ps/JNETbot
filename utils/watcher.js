// Polls Roblox for watched users joining groups and watched groups getting new members (/rwatch).
// Public endpoints only. A watch entry can belong to several servers; each gets its own alerts.
const { EmbedBuilder } = require('discord.js');
const roblox = require('./roblox');
const db = require('./db');
const settings = require('./settings');
const sc = require('./serverConfig');
const send = require('./send');
const { esc } = require('./text');

const cfg = require('../config').watcher;
const INTERVAL_MS = cfg.intervalMinutes * 60_000;
const MAX_GROUP_MEMBERS = cfg.maxGroupMembers;
const sleep = ms => new Promise(r => setTimeout(r, ms));

let migrated = false;
function store() {
  const s = db.get('rwatch', { users: {}, groups: {} });
  if (!migrated) { // older versions stored one guildId per entry
    for (const e of [...Object.values(s.users), ...Object.values(s.groups)]) {
      if (e.guildId && !e.guilds) e.guilds = { [e.guildId]: 1 };
      delete e.guildId;
      e.guilds ??= {};
    }
    migrated = true;
  }
  return s;
}
const save = () => db.saveSoon('rwatch');
const unavailable = err => err instanceof roblox.RobloxUnavailable;

/** Alert every server watching this entry. Per-server /rwatch channel → that server's 'watch' webhook → global 'watch' webhook. */
async function alert(client, guilds, embed) {
  const sent = new Set();
  for (const gid of Object.keys(guilds ?? {})) {
    try {
      const channelId = settings.forGuild(gid).alertChannelId;
      const conf = sc.forGuild(gid, 'any');
      const hook = conf?.typed('watch') ?? sc.globalWebhook('watch') ?? conf?.target('watch')?.url ?? null;
      const dest = channelId ? `ch:${channelId}` : hook ? `hook:${hook}` : null;
      if (!dest || sent.has(dest)) continue;
      sent.add(dest);
      if (channelId) { const ch = await client.channels.fetch(channelId); await ch.send({ embeds: [embed] }); }
      else await send.sendWebhook(hook, { embeds: [embed] });
    } catch (err) { console.error('❌ watch alert:', err.message); }
  }
}

/** Group members up to MAX_GROUP_MEMBERS → [{ id, name }]. Throws RobloxUnavailable if any page fails. */
async function snapshotGroup(groupId) {
  const members = []; let cursor = '';
  while (members.length < MAX_GROUP_MEMBERS) {
    const page = await roblox.getGroupMembersPage(groupId, cursor);
    members.push(...page.users);
    if (!page.next) break;
    cursor = page.next; await sleep(400);
  }
  return members;
}

async function tickUsers(client, s) {
  for (const [uid, w] of Object.entries(s.users)) {
    let groups;
    try { groups = await roblox.getUserGroups(uid); }
    catch (err) { if (unavailable(err)) { await sleep(1000); continue; } throw err; }
    const now = Object.fromEntries(groups.map(g => [g.group.id, g.group.name]));
    if (w.groups) {
      for (const [gid, name] of Object.entries(now)) {
        if (!(gid in w.groups)) {
          await alert(client, w.guilds, new EmbedBuilder().setColor(0xe67e22).setTitle('👀 Watched user joined a group')
            .setDescription(`**${esc(w.name)}** (\`${uid}\`) joined **${esc(name)}** (\`${gid}\`)\nhttps://www.roblox.com/communities/${gid}`).setTimestamp());
        }
      }
    }
    w.groups = now; save(); await sleep(700);
  }
}

async function tickGroups(client, s) {
  for (const [gid, w] of Object.entries(s.groups)) {
    let info;
    try { info = await roblox.getGroupById(gid); }
    catch (err) { if (unavailable(err)) { await sleep(1000); continue; } throw err; }
    if (!info) { await sleep(500); continue; }
    w.name = info.name;

    // Cheap check first: one request. Only read the whole member list when the count moved (or every N rounds).
    if (info.memberCount > MAX_GROUP_MEMBERS) {
      if (!w.over) {
        w.over = true; save();
        await alert(client, w.guilds, new EmbedBuilder().setColor(0x95a5a6).setDescription(`⚠️ **${esc(w.name)}** now has ${info.memberCount.toLocaleString()} members, over the ${MAX_GROUP_MEMBERS.toLocaleString()} limit. New-member alerts are paused for it.`));
      }
      await sleep(500); continue;
    }
    w.over = false;
    w.rounds = (w.rounds ?? 0) + 1;
    if (w.members && w.count === info.memberCount && w.rounds % cfg.fullScanEvery !== 0) { await sleep(500); continue; }

    let members;
    try { members = await snapshotGroup(gid); }
    catch (err) { if (unavailable(err)) { await sleep(1000); continue; } throw err; }

    if (w.members) {
      const known = new Set(w.members);
      const fresh = members.filter(m => !known.has(m.id));
      for (const m of fresh.slice(0, 10)) {
        await alert(client, w.guilds, new EmbedBuilder().setColor(0x3498db).setTitle('📥 New member in watched group')
          .setDescription(`**${esc(m.name)}** (\`${m.id}\`) joined **${esc(w.name)}** (\`${gid}\`)`).setTimestamp());
      }
      if (fresh.length > 10) await alert(client, w.guilds, new EmbedBuilder().setColor(0x3498db).setDescription(`…and ${fresh.length - 10} more new members in **${esc(w.name)}**.`));
    }
    w.members = members.map(m => m.id); w.count = info.memberCount; save(); await sleep(1000);
  }
}

async function tick(client) {
  const s = store();
  await tickUsers(client, s);
  await tickGroups(client, s);
}

/** The pause is counted from the END of a round, so rounds never overlap or pile up. */
function start(client) {
  const loop = async () => {
    try { await tick(client); } catch (err) { console.error('❌ watcher:', err.message); }
    setTimeout(loop, INTERVAL_MS);
  };
  setTimeout(loop, 15_000);
}

module.exports = { start, tick, store, save, snapshotGroup, MAX_GROUP_MEMBERS };
