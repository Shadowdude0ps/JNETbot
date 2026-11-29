// Merges servers.config.js (defaults → region → country → server) with /watch settings stored in the database.
const cfg = require('../servers.config');
const settings = require('./settings');

const resolveEnv = v => (typeof v === 'string' && v.startsWith('env:') ? process.env[v.slice(4)] || null : v || null);
const resolveAll = o => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, resolveEnv(v)]));

const BASE_EVENTS = { joins: true, leaves: false, messages: 'watched', listedUsers: true, edits: false, deletes: false };
const BASE_SCAN = { onJoin: true, onNickname: true, onMessage: false, existingMembers: false, post: 'flagged', delayMs: 4000, maxMembers: 20000 };

// guildId → where it sits in the tree
const index = new Map();
for (const [regionKey, region] of Object.entries(cfg.regions ?? {})) {
  for (const [countryKey, country] of Object.entries(region.countries ?? {})) {
    for (const [gid, server] of Object.entries(country.servers ?? {})) {
      if (index.has(String(gid))) console.warn(`⚠️  Server ${gid} is listed more than once in servers.config.js; using the first.`);
      else index.set(String(gid), { regionKey, region, countryKey, country, server: server ?? {} });
    }
  }
}

/**
 * Effective settings for a server, or null if this bot should not handle it.
 * role: 'main' | 'secondary' (only servers assigned to that bot) | 'any' (ignore the assignment)
 */
function forGuild(guildId, role = 'main') {
  guildId = String(guildId);
  const info = index.get(guildId);
  if (!info && cfg.onlyConfigured) return null;
  const s = info?.server ?? {};
  if (s.enabled === false) return null;
  if (role !== 'any' && (s.bot ?? 'main') !== role) return null;

  const d = cfg.defaults ?? {}, r = info?.region ?? {}, c = info?.country ?? {};
  const db = settings.forGuild(guildId);

  const events = { ...BASE_EVENTS, ...d.events, ...r.events, ...c.events };
  if (db.logAll) events.messages = 'all';          // /watch log-all beats inherited values…
  Object.assign(events, s.events);                  // …but anything set on the server itself beats /watch
  const scan = { ...BASE_SCAN, ...d.scan, ...r.scan, ...c.scan, ...s.scan };

  const flagged = new Set([d, r, c, s].flatMap(x => x.flaggedGroupIds ?? []).map(String));
  const inherited = resolveAll({ ...d.webhooks, ...r.webhooks, ...c.webhooks });
  const own = resolveAll(s.webhooks);

  // Destination for an event type. Specific beats generic; server beats /watch beats inherited:
  //   server hook for the type → inherited hook for the type → server default hook / log channel
  //   → /watch webhook / log channel → inherited default hook
  const target = type => {
    if (own[type]) return { url: own[type] };
    if (type !== 'default' && inherited[type]) return { url: inherited[type] };
    if (own.default) return { url: own.default };
    if (s.logChannelId) return { channelId: String(s.logChannelId) };
    if (db.webhookUrl) return { url: db.webhookUrl };
    if (db.logChannelId) return { channelId: db.logChannelId };
    if (inherited.default) return { url: inherited.default };
    return null;
  };
  // Hook set for exactly this event type (no fallback to a default hook), e.g. for 'watch' alerts
  const typed = type => own[type] || inherited[type] || null;
  const logChannels = new Set([s.logChannelId, db.logChannelId].filter(Boolean).map(String));

  return {
    guildId, bot: s.bot ?? 'main', name: s.name,
    region: info ? { key: info.regionKey, name: r.name ?? info.regionKey } : null,
    country: info ? { key: info.countryKey, name: c.name ?? info.countryKey } : null,
    events, scan, flaggedGroupIds: [...flagged],
    target, typed, isLogChannel: id => logChannels.has(String(id)),
    watchedChannels: new Set([...(s.watchedChannels ?? []), ...(db.watchedChannels ?? [])].map(String)),
    ignoreChannels: new Set((s.ignoreChannels ?? []).map(String)),
    ignoreUsers: new Set((s.ignoreUsers ?? []).map(String)),
  };
}

/** Webhook for events not tied to a server ('jointnet', 'watch') */
const globalWebhook = type => resolveEnv(cfg.global?.webhooks?.[type]);

/** Country/region names for a configured server (for "also seen in" lines) or null */
function describe(guildId) {
  const i = index.get(String(guildId));
  return i ? { name: i.server.name, country: i.country.name ?? i.countryKey, region: i.region.name ?? i.regionKey, bot: i.server.bot ?? 'main' } : null;
}

/** Group IDs flagged for this server's country/region (for commands that run in a server) */
const flaggedGroupIds = guildId => forGuild(guildId, 'any')?.flaggedGroupIds ?? [];
const defaultFlaggedGroupIds = () => (cfg.defaults?.flaggedGroupIds ?? []).map(String);

/** Startup helper: tell the owner which servers the bot is in but nobody configured (their IDs are what the config needs) */
function logUnconfigured(client, label) {
  const lines = [];
  for (const g of client.guilds.cache.values()) if (!forGuild(g.id, 'any')) lines.push(`   ${g.name}  →  ${g.id}`);
  if (lines.length) console.log(`ℹ️  ${label} is in ${lines.length} server(s) that are NOT in servers.config.js (not monitored):\n${lines.join('\n')}`);
  for (const g of client.guilds.cache.values()) {
    const c = forGuild(g.id, 'any');
    if (c && c.bot !== (label === 'Main bot' ? 'main' : 'secondary')) console.log(`ℹ️  ${label} is in "${g.name}" (${g.id}), which is assigned to the ${c.bot} bot, so ${label} ignores it.`);
  }
}

module.exports = { forGuild, globalWebhook, describe, flaggedGroupIds, defaultFlaggedGroupIds, logUnconfigured };
