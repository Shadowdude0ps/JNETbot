// "Check each person once": automatic checks only run for people who are not in here yet.
// Manual commands (/background-check, /nick-check) and JointNet acceptances always run, and then record the person here.
const db = require('./db');

const store = () => db.get('checked', { discord: {}, roblox: {} });

const has = discordId => Boolean(store().discord[discordId]);
const hasRoblox = robloxId => Boolean(store().roblox[String(robloxId)]);

function mark({ discordId = null, robloxId = null, severity = null, guildId = null, via = 'auto' }) {
  const s = store();
  const at = Date.now();
  if (discordId) s.discord[discordId] = { at, robloxId: robloxId ? String(robloxId) : null, severity, guildId, via };
  if (robloxId) s.roblox[String(robloxId)] = { at, discordId, severity, via };
  db.saveSoon('checked');
}

/** Forget a person so they get checked again next time. → how many records were removed */
function clear({ discordId = null, robloxId = null }) {
  const s = store();
  let n = 0;
  const ids = new Set(robloxId ? [String(robloxId)] : []);
  if (discordId && s.discord[discordId]) {
    if (s.discord[discordId].robloxId) ids.add(s.discord[discordId].robloxId);
    delete s.discord[discordId]; n++;
  }
  for (const id of ids) {
    if (s.roblox[id]) { delete s.roblox[id]; n++; }
    for (const [d, row] of Object.entries(s.discord)) if (row.robloxId === id) { delete s.discord[d]; n++; }
  }
  if (n) db.saveSoon('checked', 500);
  return n;
}

function stats() {
  const s = store();
  const by = { red: 0, orange: 0, green: 0, other: 0 };
  for (const r of Object.values(s.discord)) by[r.severity in by ? r.severity : 'other']++;
  return { discord: Object.keys(s.discord).length, roblox: Object.keys(s.roblox).length, ...by };
}

module.exports = { has, hasRoblox, mark, clear, stats };
