// Which Roblox account belongs to which Discord user.
// Sources, strongest first: jointnet (staff-accepted request) > manual (staff passed discord: to /background-check) > nickname (a guess).
const db = require('./db');

const store = () => db.get('links', { byDiscord: {} });
const RANK = { jointnet: 3, manual: 2, nickname: 1 };
const rank = s => RANK[s ?? 'jointnet'] ?? 0; // entries from older versions had no source: they came from JointNet

const get = discordId => store().byDiscord[discordId] ?? null;

/** Never lets a weaker source overwrite a stronger one. → true if stored */
function set(discordId, { robloxId, robloxName, source }) {
  const cur = get(discordId);
  if (cur && rank(cur.source) > rank(source)) return false;
  store().byDiscord[discordId] = { robloxId: String(robloxId), robloxName, source, at: Date.now() };
  db.saveSoon('links');
  return true;
}

module.exports = { get, set };
