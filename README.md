# BackgroundBot v2

Roblox background checks for Discord communities. It logs joins and messages, checks people's Roblox accounts
**once each**, watches groups, and can run a second bot account (token 2) that checks people in *other* servers and
cross-references them with yours.

## How a check works
1. A trigger fires for someone **new to the bot**: they join, set/change a nickname, speak for the first time, or the startup sweep finds them.
2. The Roblox account comes from a **link** (JointNet acceptance or `/background-check discord:`) or a **clear nickname**
   (`Name`, `[Rank] Name`, `Name | 12345`, `Display (@Name)`). Ambiguous nicknames like `John Smith` are *never* auto-checked.
3. The report shows account age, friends, groups, previous names, your lists, and **"Also seen in"** (other servers of yours where that person was seen).
4. Groups are checked against: `/list add-group` entries, `FLAGGED_GROUP_IDS`, and the flagged groups of that server's **country/region**.
5. The person is remembered. **They are not checked automatically again.** `/checked clear` makes someone eligible again.
   Manual commands (`/background-check`, `/nick-check`) and JointNet acceptances always run.

Severity: 🔴 blacklist / banned / blacklisted group · 🟠 watchlist, new account, no friends/groups, or **incomplete data** · 🟢 clean.
Trusted people and groups are never flags. If Roblox doesn't answer, the result says so and is **not** recorded as done; it retries later.

## Config layout (`servers.config.js`)
```
defaults  →  region (Europe)  →  country (Ireland)  →  server
```
Every level can set `events` (what's logged), `scan` (who's checked), `webhooks` (where it goes) and `flaggedGroupIds`.
Later levels win. Ireland has its own complete section. Copy it for other countries. Webhooks are written as `'env:NAME'`.

**Servers & the two bots.** Each server has `bot: 'main'` (default) or `bot: 'secondary'`; exactly one bot handles it, so nothing is logged twice.
Put your own servers on `main`. Put the *other* servers token 2 sits in on `secondary`: people there get checked once, their groups are checked,
and every sighting is recorded for the "Also seen in" line. Token 2 runs inside the same process as the main bot (it is a second account,
not a separate service), so restarting the app restarts both.

`onlyConfigured: true` means a server is monitored only if listed. On startup the console prints every server the bot is in that isn't listed, with its ID, ready to paste.

`/watch` commands (per-server tweaks stored in the database) sit between country and server: anything set on the server entry itself wins,
`/watch` beats country/region/defaults. A webhook named for the event (`checks`, `joins`…) beats a plain `default` one.

## Commands (staff only; replies are private unless `REPORTS_EPHEMERAL=false`)
| Command | What it does |
|---|---|
| `/background-check user [discord]` | Full report; links the accounts if you pass `discord` |
| `/nick-check member` | Check the Roblox account in someone's nickname |
| `/bulk-check users` | Quick triage of up to 30 names |
| `/group-check group_id` | Scan a Roblox group's members against your lists |
| `/list add-roblox / add-discord / add-group / remove-* / view / audit` | Blacklist, watchlist, trusted; `audit` shows who changed what |
| `/checked stats / status / clear` | The "checked once" memory |
| `/watch set-log / set-webhook / clear-webhook / add-channel / remove-channel / log-all / status` | Per-server logging setup; `status` shows what is actually in effect |
| `/rwatch channel / user-add / user-remove / group-add / group-remove / view` | Alerts when watched users join groups or watched groups get members (per server) |

## Setup
1. Developer Portal → Bot: enable **Server Members** and **Message Content** intents (both bots). Turn **Public Bot** off.
2. Copy `.env.example` to `.env` and fill it in (or set the variables on your host). Use MongoDB on hosts with a temporary disk.
3. Edit `servers.config.js`: put server IDs under `ireland.servers`.
4. `npm install` then `npm start`. Node 18+.

**JointNet:** POST `/api/jointnet/accepted` with header `x-api-key`. Returns `503` + `Retry-After` while the bot is starting; failures to verify are posted to staff, never silent.

## Good to know
- Edits and deletes are logged only for messages the bot still has cached. Leaves, nickname changes and deleted messages during downtime can't be recovered by catch-up.
- Message logging means telling your members, and the Message Content intent needs Discord approval once a bot is in 100+ servers.
- Data lives in single documents per store (`checked`, `presence`, `lists`…). Fine for tens of thousands of people; very large communities should limit `existingMembers`.
