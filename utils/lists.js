// Roblox users, Discord users and Roblox groups on named lists (blacklist / watchlist / trusted).
// One entry per (type, id): { type, id, name, list, reason, addedBy, at }
const db = require('./db');

const store = () => db.get('lists', { entries: {} });
const audit = () => db.get('listlog', { rows: [] });
const key = (type, id) => `${type}:${id}`;

function log(row) {
  const a = audit();
  a.rows.unshift({ ...row, at: Date.now() });
  if (a.rows.length > 500) a.rows.length = 500;
  db.save('listlog');
}

/** → the entry that was replaced (or null) */
function add(type, id, { name, list, reason, addedBy }) {
  const prev = store().entries[key(type, id)] ?? null;
  store().entries[key(type, id)] = { type, id: String(id), name, list, reason, addedBy, at: Date.now() };
  db.save('lists');
  log({ action: prev ? 'update' : 'add', type, id: String(id), name, list, prevList: prev?.list ?? null, by: addedBy });
  return prev;
}

function remove(type, id, by = null) {
  const e = store().entries;
  const prev = e[key(type, id)];
  if (!prev) return false;
  delete e[key(type, id)];
  db.save('lists');
  log({ action: 'remove', type, id: String(id), name: prev.name, list: prev.list, prevList: prev.list, by });
  return true;
}

const get = (type, id) => store().entries[key(type, id)] ?? null;

function all({ type, list } = {}) {
  return Object.values(store().entries)
    .filter(e => (!type || e.type === type) && (!list || e.list === list))
    .sort((a, b) => b.at - a.at);
}

const recentChanges = (n = 15) => audit().rows.slice(0, n);

/**
 * Groups (from roblox.getUserGroups) that are blacklisted/watchlisted, on FLAGGED_GROUP_IDS, or in extraIds
 * (country/region lists from servers.config.js). Trusted groups are NOT flags.  → [{ group, role, entry }]
 */
function listedGroups(userGroups, extraIds = []) {
  const cfgIds = new Set([...require('../config').roblox.flaggedGroupIds, ...extraIds].map(String));
  return userGroups
    .map(g => {
      const own = get('group', g.group.id);
      const entry = own ?? (cfgIds.has(String(g.group.id)) ? { list: 'blacklist', reason: 'Flagged in config', name: g.group.name } : null);
      return { ...g, entry };
    })
    .filter(g => g.entry && g.entry.list !== 'trusted');
}

/** Groups on the trusted list → [{ group, role, entry }] */
const trustedGroups = userGroups =>
  userGroups.map(g => ({ ...g, entry: get('group', g.group.id) })).filter(g => g.entry?.list === 'trusted');

module.exports = { add, remove, get, all, listedGroups, trustedGroups, recentChanges };
