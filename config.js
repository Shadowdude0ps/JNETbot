/**
 * BackgroundBot configuration (environment-driven). Safe to commit: contains NO secrets.
 * Servers / regions / countries live in servers.config.js. See .env.example for variable names.
 */
require('dotenv').config();

const list = v => (v ?? '').split(',').map(s => s.trim()).filter(Boolean);
const bool = (v, d = false) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

module.exports = {
  discord: {
    token: process.env.BOT_TOKEN,
    guildId: process.env.GUILD_ID || null,           // register slash commands instantly in one server
    ownerId: process.env.OWNER_ID || null,           // can always use every command
    staffRoleIds: list(process.env.STAFF_ROLE_IDS),  // roles that can use commands (admins always can)
  },

  // Optional second bot account ("token 2"): no slash commands, never replies.
  // It handles every server marked  bot: 'secondary'  in servers.config.js.
  secondary: {
    enabled: Boolean(process.env.SECONDARY_BOT_TOKEN),
    token: process.env.SECONDARY_BOT_TOKEN || null,
  },

  database: {
    mongoUri: process.env.MONGODB_URI || null,       // blank = local JSON files in /data (set DATA_DIR to move them)
    mongoDb: process.env.MONGODB_DB || 'backgroundbot',
  },

  roblox: {
    timeoutMs: num(process.env.ROBLOX_TIMEOUT_MS, 6000),
    flaggedGroupIds: list(process.env.FLAGGED_GROUP_IDS), // flagged on EVERY check (more per country in servers.config.js)
    newAccountDays: num(process.env.NEW_ACCOUNT_DAYS, 30),
    maxConcurrent: num(process.env.ROBLOX_MAX_CONCURRENT, 3), // parallel requests to Roblox
    minGapMs: num(process.env.ROBLOX_MIN_GAP_MS, 150),       // minimum spacing between request starts
    cacheTtlMs: num(process.env.ROBLOX_CACHE_MS, 60_000),    // short GET cache
  },

  watcher: {
    intervalMinutes: num(process.env.WATCH_INTERVAL_MIN, 3),     // pause BETWEEN polling rounds
    maxGroupMembers: num(process.env.WATCH_MAX_GROUP_MEMBERS, 3000),
    fullScanEvery: num(process.env.WATCH_FULL_SCAN_EVERY, 20),   // re-read a group's member list at least every N rounds
  },

  reports: {
    ephemeral: bool(process.env.REPORTS_EPHEMERAL, true), // command replies visible only to the staff member who ran them
  },

  jointnet: {
    enabled: bool(process.env.JOINTNET_ENABLED, true),
    apiKey: process.env.JOINTNET_API_KEY || null,
    alertWebhookUrl: process.env.JOINTNET_ALERT_WEBHOOK || null,
    alertChannelId: process.env.JOINTNET_ALERT_CHANNEL_ID || null,
    pingRoleId: process.env.JOINTNET_PING_ROLE_ID || null,
    alwaysPost: bool(process.env.JOINTNET_ALWAYS_POST, true),
  },
};
