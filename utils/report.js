const { EmbedBuilder } = require('discord.js');
const roblox = require('./roblox');
const lists = require('./lists');
const config = require('../config');
const { cut, esc } = require('./text');

// Run a Roblox call; a failure becomes { ok:false } instead of silently looking like "nothing found".
async function safe(p) {
  try { return { ok: true, value: await p }; }
  catch (err) { if (err instanceof roblox.RobloxUnavailable) return { ok: false, value: null }; throw err; }
}

/** Everything we pull about a user. full:false = just groups + friends (bulk checks). missing = calls Roblox didn't answer. */
async function gather(user, { full = true } = {}) {
  const calls = { groups: roblox.getUserGroups(user.Id), friends: roblox.getFriendCount(user.Id) };
  if (full) Object.assign(calls, {
    followers: roblox.getFollowerCount(user.Id), following: roblox.getFollowingCount(user.Id),
    history: roblox.getUsernameHistory(user.Id), avatar: roblox.getAvatarUrl(user.Id),
  });
  const out = { groups: [], friends: null, followers: null, following: null, history: [], avatar: null, missing: [] };
  await Promise.all(Object.entries(calls).map(async ([k, p]) => {
    const r = await safe(p);
    if (r.ok) out[k] = r.value ?? out[k]; else out.missing.push(k);
  }));
  return out;
}

/** Turn profile + gathered data into notes and a severity. Trusted never hides a blacklist/ban/incomplete data. */
function assess(user, d, { discordId = null, flaggedGroupIds = [] } = {}) {
  const age = roblox.accountAgeDays(user.created);
  const rEntry = lists.get('roblox', user.Id);
  const dEntry = discordId ? lists.get('discord', discordId) : null;
  const flagged = lists.listedGroups(d.groups, flaggedGroupIds);
  const trustedGroups = lists.trustedGroups(d.groups);
  const trusted = rEntry?.list === 'trusted' || dEntry?.list === 'trusted';
  const groupsKnown = !d.missing.includes('groups');

  const notes = [], tags = [];
  const add = (note, tag) => { notes.push(note); if (tag) tags.push(tag); };

  if (user.isBanned) add('⛔ Roblox account is banned', '⛔ banned');
  if (d.missing.length) add(`⚠️ Roblox didn't answer for: ${d.missing.join(', ')}. This check is **incomplete**.`, '⚠️ incomplete');
  if (age !== null && age < config.roblox.newAccountDays) add(`🆕 New account (${age} days old)`, `🆕 ${age}d old`);
  if (d.friends === 0) add('👤 No friends', 'no friends');
  if (groupsKnown && !d.groups.length) add('👥 In no groups', 'no groups');
  for (const [label, e] of [['Roblox user', rEntry], ['Discord user', dEntry]]) {
    if (!e) continue;
    const icon = e.list === 'trusted' ? '✅' : '🚩';
    add(`${icon} ${label} on **${e.list}**: ${esc(e.reason) || 'no reason given'}`, `${icon} ${e.list}`);
  }
  for (const g of flagged) add(`🚩 In ${g.entry.list === 'watchlist' ? 'watched' : 'flagged'} group **${esc(g.group.name)}** (${esc(g.role.name)}): ${esc(g.entry.reason) || 'no reason given'}`, `🚩 group: ${g.group.name}`);
  for (const g of trustedGroups) add(`✅ In trusted group **${esc(g.group.name)}**`, null);

  const red = user.isBanned || rEntry?.list === 'blacklist' || dEntry?.list === 'blacklist' || flagged.some(g => g.entry.list === 'blacklist');
  const watch = rEntry?.list === 'watchlist' || dEntry?.list === 'watchlist' || flagged.some(g => g.entry.list === 'watchlist');
  const soft = (age !== null && age < config.roblox.newAccountDays) || d.friends === 0 || (groupsKnown && !d.groups.length);
  const severity = red ? 'red' : (watch || d.missing.length || (soft && !trusted)) ? 'orange' : 'green';

  return { severity, notes, tags, flagged, trustedGroups, age, rEntry, dEntry };
}

/** Full background report → { embed, severity, incomplete } */
async function buildReport(user, { discordId = null, extraNotes = [], flaggedGroupIds = [] } = {}) {
  const d = await gather(user);
  const a = assess(user, d, { discordId, flaggedGroupIds });
  const notes = [...extraNotes, ...a.notes];

  const flaggedIds = new Set(a.flagged.map(g => g.group.id));
  const sorted = [...d.groups].sort((x, y) => (flaggedIds.has(y.group.id) - flaggedIds.has(x.group.id)) || y.role.rank - x.role.rank);
  const groupLines = sorted.map(g => `${flaggedIds.has(g.group.id) ? '🚩 ' : ''}**${esc(g.group.name)}**: ${esc(g.role.name)} (${g.role.rank})`);

  const embed = new EmbedBuilder()
    .setColor({ red: 0xe74c3c, orange: 0xe67e22, green: 0x2ecc71 }[a.severity])
    .setTitle(`${user.Username}${user.DisplayName !== user.Username ? ` (${user.DisplayName})` : ''}`)
    .setURL(`https://www.roblox.com/users/${user.Id}/profile`)
    .addFields(
      { name: 'User ID', value: String(user.Id), inline: true },
      { name: 'Created', value: user.created ? `<t:${Math.floor(new Date(user.created) / 1000)}:D> (${a.age}d)` : 'Unknown', inline: true },
      { name: 'Social', value: `Friends ${d.friends ?? '?'} · Followers ${d.followers ?? '?'} · Following ${d.following ?? '?'}` },
      { name: 'Notes', value: notes.length ? cut(notes.join('\n'), 1024) : '✅ Nothing notable' },
      { name: `Groups (${d.groups.length}${d.missing.includes('groups') ? ', unknown' : ''})`, value: groupLines.length ? cut(groupLines.join('\n'), 1024) : (d.missing.includes('groups') ? '⚠️ Not loaded' : 'None') },
    )
    .setTimestamp();
  if (d.history.length) embed.addFields({ name: 'Previous usernames', value: cut(esc(d.history.map(h => h.name).join(', ')), 1024) });
  if (user.description) embed.addFields({ name: 'Bio', value: cut(esc(user.description), 500) });
  if (d.avatar) embed.setThumbnail(d.avatar);
  return { embed, severity: a.severity, incomplete: d.missing.length > 0 };
}

module.exports = { buildReport, assess, gather };
