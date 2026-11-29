// Roblox web API client (public endpoints, no key).
// Contract: a function returns null/[] when Roblox ANSWERED "not found", and THROWS RobloxUnavailable when
// Roblox did not answer (timeout / 429 / 5xx). Callers must never treat "no answer" as "clean".
const config = require('../config').roblox;
const sleep = ms => new Promise(r => setTimeout(r, ms));

class RobloxUnavailable extends Error {
  constructor(msg) { super(msg || 'Roblox API unavailable'); this.name = 'RobloxUnavailable'; }
}

const RETRIES = 1;
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

// ── concurrency limit + spacing, so several commands plus the watcher don't trigger 429s ──
let active = 0;
const waiting = [];
const slot = async () => { if (active < config.maxConcurrent) { active++; return; } await new Promise(r => waiting.push(r)); };
const release = () => { const next = waiting.shift(); if (next) next(); else active--; };
let lastStart = 0;
async function pace() {
  const now = Date.now();
  const at = Math.max(now, lastStart + config.minGapMs);
  lastStart = at;
  if (at > now) await sleep(at - now);
}

// ── short GET cache ──
const cache = new Map();
function remember(url, data) {
  if (config.cacheTtlMs <= 0) return;
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  cache.set(url, { data, exp: Date.now() + config.cacheTtlMs });
}

async function robloxFetch(url, options = {}) {
  const isGet = !options.method || options.method === 'GET';
  if (isGet) { const hit = cache.get(url); if (hit && hit.exp > Date.now()) return hit.data; }

  let lastErr = new RobloxUnavailable('request failed');
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    let delay = 1500 * (attempt + 1);
    let retry = true;
    await slot();
    const started = Date.now();
    try {
      await pace();
      const res = await fetch(url, {
        ...options,
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'backgroundbot/2.0', ...(options.headers || {}) },
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      console.log(`[roblox] ${res.status} ${Date.now() - started}ms ${url}`);
      if (res.ok) {
        const data = res.status === 204 ? null : await res.json();
        if (isGet) remember(url, data);
        return data;
      }
      if (res.status === 400 || res.status === 404) { if (isGet) remember(url, null); return null; } // Roblox answered: not found
      lastErr = new RobloxUnavailable(`HTTP ${res.status}`);
      retry = RETRYABLE.has(res.status);
      const ra = Number(res.headers.get('Retry-After'));
      if (ra > 0) delay = Math.min(ra * 1000, 5000);
    } catch (err) {
      lastErr = new RobloxUnavailable(err.message);
      console.error(`[roblox] ${url} failed after ${Date.now() - started}ms: ${err.message}`);
    } finally {
      release();
    }
    if (!retry || attempt === RETRIES) break;
    await sleep(delay);
  }
  throw lastErr;
}

const enc = encodeURIComponent;
const isId = v => /^\d+$/.test(String(v));

async function getUserByName(username) {
  const data = await robloxFetch('https://users.roblox.com/v1/usernames/users', {
    method: 'POST', body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }),
  });
  const u = data?.data?.[0];
  return u ? { Id: u.id, Username: u.name, DisplayName: u.displayName } : null;
}

async function getUserById(userId) {
  if (!isId(userId)) return null;
  const data = await robloxFetch(`https://users.roblox.com/v1/users/${enc(userId)}`);
  if (!data?.id) return null;
  return {
    Id: data.id, Username: data.name, DisplayName: data.displayName,
    description: data.description ?? '', created: data.created ?? null,
    isBanned: Boolean(data.isBanned), hasVerifiedBadge: Boolean(data.hasVerifiedBadge),
  };
}

async function getUsernameHistory(userId) {
  const data = await robloxFetch(`https://users.roblox.com/v1/users/${enc(userId)}/username-history?limit=100&sortOrder=Desc`);
  return (data?.data ?? []).map(n => ({ name: n.name }));
}

async function count(url) {
  const data = await robloxFetch(url);
  return typeof data?.count === 'number' ? data.count : null; // null = Roblox has no number for this user
}
const getFriendCount    = id => count(`https://friends.roblox.com/v1/users/${enc(id)}/friends/count`);
const getFollowerCount  = id => count(`https://friends.roblox.com/v1/users/${enc(id)}/followers/count`);
const getFollowingCount = id => count(`https://friends.roblox.com/v1/users/${enc(id)}/followings/count`);

async function getUserGroups(userId) {
  const data = await robloxFetch(`https://groups.roblox.com/v2/users/${enc(userId)}/groups/roles`);
  return (data?.data ?? []).filter(g => g?.group?.name);
}

async function getAvatarUrl(userId) {
  const data = await robloxFetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${enc(userId)}&size=420x420&format=Png&isCircular=false`);
  const item = data?.data?.[0];
  return item?.state === 'Completed' ? item.imageUrl : null;
}

async function getGroupById(groupId) {
  if (!isId(groupId)) return null;
  const data = await robloxFetch(`https://groups.roblox.com/v1/groups/${enc(groupId)}`);
  return data?.id ? data : null;
}

function accountAgeDays(created) {
  const t = new Date(created).getTime();
  if (!created || Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86_400_000));
}

async function getUsersByNames(usernames) {
  const data = await robloxFetch('https://users.roblox.com/v1/usernames/users', {
    method: 'POST', body: JSON.stringify({ usernames, excludeBannedUsers: false }),
  });
  return (data?.data ?? []).map(u => ({ Id: u.id, Username: u.name, requested: u.requestedUsername }));
}

// One page of group members → { users: [{ id, name }], next } (throws RobloxUnavailable on failure)
async function getGroupMembersPage(groupId, cursor = '') {
  const data = await robloxFetch(`https://groups.roblox.com/v1/groups/${enc(groupId)}/users?limit=100&sortOrder=Asc${cursor ? `&cursor=${enc(cursor)}` : ''}`);
  if (!data) return { users: [], next: null };
  return { users: (data.data ?? []).map(m => ({ id: m.user.userId, name: m.user.username })), next: data.nextPageCursor ?? null };
}

module.exports = {
  RobloxUnavailable,
  getUsersByNames, getGroupMembersPage,
  getUserByName, getUserById, getUsernameHistory,
  getFriendCount, getFollowerCount, getFollowingCount,
  getUserGroups, getGroupById, getAvatarUrl, accountAgeDays,
};
