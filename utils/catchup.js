// Backfills what happened while the bot was offline (Discord never replays missed events).
//   • joins    → members whose join time is after the bot went offline
//   • messages → recent history of watched channels (every readable text channel in 'all' mode)
// Not recoverable: leaves, nickname changes, edits and deleted messages during downtime.
// Both bots (main + token 2) catch up on the servers assigned to them. The heartbeat only starts once both are done,
// and the "went offline at" time is captured ONCE at boot so neither run overwrites it.
const { ChannelType, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const db = require('./db');
const sc = require('./serverConfig');
const { deliver } = require('./deliver');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = () => db.get('uptime', { lastOnlineAt: null });
const MAX_PAGES = 5;            // 500 messages per channel
const MAX_MEMBERS_SCAN = 20000; // skip join backfill for bigger servers
const HEARTBEAT_MS = 15_000;

let bootSince = null;
let pending = 0;
let heartbeatTimer = null;

function heartbeat() { store().lastOnlineAt = Date.now(); db.save('uptime'); }
function startHeartbeat() { if (heartbeatTimer) return; heartbeat(); heartbeatTimer = setInterval(heartbeat, HEARTBEAT_MS); heartbeatTimer.unref(); }

/** Call once at boot (after db.init) with how many catch-up runs to wait for (1 bot or 2). */
function begin(expectedRuns) { bootSince = store().lastOnlineAt; pending = expectedRuns; }
function finish() { if (pending > 0 && --pending === 0) startHeartbeat(); }
/** Graceful shutdown: record "offline from now" so the next start has nothing to re-post. */
function markOffline() { if (heartbeatTimer) clearInterval(heartbeatTimer); store().lastOnlineAt = Date.now(); return db.save('uptime'); }

async function messagesSince(channel, since) {
  const out = []; let before;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!page?.size) break;
    const arr = [...page.values()];
    out.push(...arr.filter(m => m.createdTimestamp > since));
    before = arr[arr.length - 1].id;
    if (arr[arr.length - 1].createdTimestamp <= since) break;
    await sleep(300);
  }
  return out;
}

async function run(client, monitor, role) {
  const since = bootSince;
  if (!since) return;
  const downMs = Date.now() - since;
  if (downMs < 90_000) return; // quick restart: nothing meaningful missed
  console.log(`⏪ [${role}] Catching up on ${Math.round(downMs / 60000)} min of downtime…`);

  for (const guild of client.guilds.cache.values()) {
    const conf = sc.forGuild(guild.id, role);
    if (!conf) continue;
    let joins = 0, msgs = 0;
    try {
      if ((conf.events.joins || conf.scan.onJoin) && guild.memberCount <= MAX_MEMBERS_SCAN) {
        const members = await guild.members.fetch().catch(() => null);
        const joined = [...(members?.values() ?? [])].filter(m => m.joinedTimestamp > since).sort((a, b) => a.joinedTimestamp - b.joinedTimestamp);
        for (const m of joined) { await monitor.onJoin(m, conf, true); joins++; await sleep(450); }
      }

      if (conf.events.messages !== 'off') {
        const me = guild.members.me;
        const channels = [...guild.channels.cache.values()].filter(c =>
          [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(c.type) &&
          !conf.isLogChannel(c.id) && !conf.ignoreChannels.has(c.id) &&
          (conf.events.messages === 'all' || conf.watchedChannels.has(c.id)) &&
          c.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]));
        const all = [];
        for (const c of channels) all.push(...await messagesSince(c, since));
        all.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
        for (const m of all) { await monitor.onMessage(m, conf, true); msgs++; await sleep(450); }
      }

      if (conf.events.joins || conf.events.messages !== 'off') {
        const note = new EmbedBuilder().setColor(0x95a5a6).setTitle('⏪ Back online')
          .setDescription(`BackgroundBot was offline <t:${Math.floor(since / 1000)}:R> → now. Caught up: **${joins}** join(s), **${msgs}** message(s).\n` +
            '*Leaves, nickname changes, edits and deleted messages during downtime can\'t be recovered.*');
        await deliver(guild, conf, ['status', 'joins'], note);
      }
    } catch (err) { console.error(`❌ catch-up (${guild.name}):`, err.message); }
  }
  console.log(`⏪ [${role}] Catch-up done.`);
}

module.exports = { begin, run, finish, markOffline, startHeartbeat };
