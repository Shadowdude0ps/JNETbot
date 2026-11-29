/**
 * ════════════════════════════════════════════════════════════════════════════
 *  SERVERS · REGIONS · COUNTRIES
 * ════════════════════════════════════════════════════════════════════════════
 * Safe to commit: webhook URLs are NOT stored here. Write 'env:NAME' and put the real URL in .env / your host.
 *
 * HOW SETTINGS FLOW (later wins):
 *     defaults  →  region  →  country  →  server        (and /watch commands sit just below the server level)
 *
 * Every level can set:
 *   events    what gets LOGGED         joins · leaves · messages · listedUsers · edits · deletes
 *   scan      who gets BACKGROUND-CHECKED   onJoin · onNickname · onMessage · existingMembers · post
 *   webhooks  where it goes            default · joins · leaves · messages · checks · status · watch
 *   flaggedGroupIds   Roblox groups that count as a red flag at this level
 * Servers can also set: name · bot · enabled · logChannelId · watchedChannels · ignoreChannels · ignoreUsers
 *
 * EACH PERSON IS CHECKED ONCE. After a person's first automatic check (and any manual /background-check) they are
 * remembered and skipped. Use /checked clear to make someone eligible again.
 *
 * TWO BOTS. bot: 'main' (default) = the main bot, bot: 'secondary' = token 2 (SECONDARY_BOT_TOKEN).
 * Each server is handled by exactly one of them, so nothing is logged twice. Invite the right bot to each server.
 *
 * Right-click a server → Copy Server ID to get the keys used under `servers`.
 */
module.exports = {
  // true  = only servers listed below are monitored (recommended: a stray invite can't start logging)
  // false = every server the bot is in is monitored using `defaults` only
  onlyConfigured: true,

  // ══ 1. DEFAULTS: apply everywhere unless a region / country / server changes them ══════════════
  defaults: {
    events: {
      joins: true,          // 📥 member joined (red if on a list)
      leaves: false,        // 📤 member left
      messages: 'watched',  // 'off' | 'watched' (watchedChannels + listed users) | 'all'
      listedUsers: true,    // always log messages from blacklist/watchlist users
      edits: false,         // ✏️ log edits of messages that would be logged (cached messages only)
      deletes: false,       // 🗑️ log deletes of messages that would be logged (cached messages only)
    },
    scan: {
      onJoin: true,           // check a new member (their Roblox account comes from a JointNet link or their nickname)
      onNickname: true,       // check when a nickname is set/changed (Bloxlink / RoVer / JointNet rename people)
      onMessage: false,       // check a person the first time they talk (catches people who joined before we were here)
      existingMembers: false, // on startup, slowly check every current member who has never been checked
      post: 'flagged',        // 'all' | 'flagged' (orange + red) | 'red'
      delayMs: 4000,          // pause between automatic checks, to stay friendly with Roblox
      maxMembers: 20000,      // don't sweep servers bigger than this
    },
    webhooks: {
      default: 'env:WEBHOOK_DEFAULT',
    },
    flaggedGroupIds: [],      // also see FLAGGED_GROUP_IDS in .env (applies to everything)
  },

  // ══ 2. REGIONS → COUNTRIES → SERVERS ═══════════════════════════════════════════════════════════
  regions: {

    // ───────────────────────────── EUROPE ─────────────────────────────
    europe: {
      name: 'Europe',
      // Region-wide overrides go here (optional), e.g.:
      // events: { leaves: true },
      // flaggedGroupIds: ['1234567'],

      countries: {

        // ═════════════════════════ 🇮🇪 IRELAND ═════════════════════════
        // Everything for Ireland in one place: what is logged, who is checked, where it is posted, and which
        // servers each bot sits in.
        ireland: {
          name: 'Ireland',

          // What gets logged in Irish servers (overrides defaults)
          events: {
            joins: true,
            leaves: true,
            messages: 'watched',   // 'all' to log everything
            listedUsers: true,
            edits: true,
            deletes: true,
          },

          // Who gets background-checked (once each) in Irish servers, on either bot
          scan: {
            onJoin: true,
            onNickname: true,
            onMessage: true,         // also check anyone the first time they speak
            existingMembers: true,   // slowly work through current members who were never checked
            post: 'flagged',         // only post when something is orange/red; use 'all' to see every check
            delayMs: 4000,
          },

          // Where Irish output goes
          webhooks: {
            default: 'env:WEBHOOK_IRELAND_LOGS',     // joins, leaves, messages, edits, deletes, status
            checks:  'env:WEBHOOK_IRELAND_CHECKS',   // background-check reports (falls back to default if unset)
            // watch: 'env:WEBHOOK_IRELAND_WATCH',   // /rwatch alerts for Irish servers (if no /rwatch channel is set)
          },

          // Roblox groups that count as a red flag for ANY person checked in Ireland (on top of /list add-group)
          flaggedGroupIds: [
            // '1234567',
          ],

          // ── Servers. Paste the server ID as the key. ──
          servers: {
            // 1) YOUR OWN Irish servers → main bot: logging + checking
            // '111111111111111111': {
            //   name: 'Ireland HQ',
            //   bot: 'main',
            //   watchedChannels: ['222222222222222222'],   // log every message here
            //   ignoreChannels: [],
            //   ignoreUsers: [],
            // },

            // 2) OTHER servers that token 2 sits in → people there are background-checked (once), their groups
            //    are checked against the flagged groups, and every sighting is recorded so reports say
            //    "Also seen in: ..." across all of your servers. Nothing is logged unless you turn it on.
            // '333333333333333333': {
            //   name: 'Other server A',
            //   bot: 'secondary',
            //   events: { joins: false, leaves: false, messages: 'off', listedUsers: false, edits: false, deletes: false },
            //   scan: { onJoin: true, onNickname: true, onMessage: true, existingMembers: true, post: 'flagged' },
            // },
          },
        },

        // ───── Template for another country: copy, rename, fill in ─────
        // uk: {
        //   name: 'United Kingdom',
        //   events: { messages: 'off' },
        //   scan: { existingMembers: false },
        //   webhooks: { default: 'env:WEBHOOK_UK_LOGS', checks: 'env:WEBHOOK_UK_CHECKS' },
        //   flaggedGroupIds: [],
        //   servers: { /* '123…': { name: '…', bot: 'main' } */ },
        // },
      },
    },

    // ───── Template for another region ─────
    // north_america: { name: 'North America', countries: { usa: { name: 'United States', servers: {} } } },
  },

  // ══ 3. NOT TIED TO A SERVER ════════════════════════════════════════════════════════════════════
  global: {
    webhooks: {
      jointnet: 'env:WEBHOOK_JOINTNET', // JointNet accepted-request reports
      watch: 'env:WEBHOOK_WATCH',       // /rwatch alerts (used when a server has no /rwatch channel or 'watch' webhook)
    },
  },
};
