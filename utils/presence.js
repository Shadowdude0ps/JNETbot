// "Sees": which of the servers we monitor (either bot) each Discord user has been seen in.
// Used to add "Also seen in: ..." to background reports.
const db = require('./db');

const store = () => db.get('presence', { names: {}, people: {} });

function rememberGuild(guild) {
  const s = store();
  if (s.names[guild.id] !== guild.name) { s.names[guild.id] = guild.name; db.saveSoon('presence'); }
}

function seen(guild, userId) {
  const s = store();
  const p = s.people[userId] ?? (s.people[userId] = {});
  if (p[guild.id]) return;
  p[guild.id] = Date.now();
  s.names[guild.id] = guild.name;
  db.saveSoon('presence');
}

function left(guildId, userId) {
  const p = store().people[userId];
  if (!p?.[guildId]) return;
  delete p[guildId];
  if (!Object.keys(p).length) delete store().people[userId];
  db.saveSoon('presence');
}

/** Other monitored servers this user was seen in → [{ guildId, name }] */
function elsewhere(userId, exceptGuildId) {
  const s = store();
  return Object.keys(s.people[userId] ?? {})
    .filter(g => g !== String(exceptGuildId))
    .map(g => ({ guildId: g, name: s.names[g] ?? g }));
}

module.exports = { rememberGuild, seen, left, elsewhere };
