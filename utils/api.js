// POST /api/jointnet/accepted  (header: x-api-key)
// Called by JointNet when staff accept a request. Runs the background check and reports it.
// Answers 503 until the bot is fully started (databases loaded, Discord connected) so JointNet can retry
// instead of getting a "clean" report built from empty lists.
const crypto = require('crypto');
const { routes } = require('../keep_alive');
const config = require('../config');
const roblox = require('./roblox');
const links = require('./links');
const checked = require('./checked');
const sc = require('./serverConfig');
const send = require('./send');
const { buildReport } = require('./report');
const { EmbedBuilder } = require('discord.js');
const { esc } = require('./text');

let client = null;
const setClient = c => { client = c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function keyOk(provided) {
  const want = config.jointnet.apiKey;
  if (!want || !provided) return false;
  const a = Buffer.from(String(provided)), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function resolveRbx(p) {
  let rbx = p.robloxId ? await roblox.getUserById(p.robloxId) : null;
  if (!rbx && p.robloxName) { const hit = await roblox.getUserByName(p.robloxName); rbx = hit ? await roblox.getUserById(hit.Id) : null; }
  return rbx;
}

async function post(embed, { ping = false } = {}) {
  const j = config.jointnet;
  const content = ping && j.pingRoleId ? `<@&${j.pingRoleId}>` : undefined;
  const allowedMentions = { roles: content ? [j.pingRoleId] : [] };
  const hookUrl = sc.globalWebhook('jointnet') || j.alertWebhookUrl;
  if (hookUrl) return send.sendWebhook(hookUrl, { content, embeds: [embed], allowedMentions });
  if (j.alertChannelId && client) {
    const ch = await client.channels.fetch(j.alertChannelId);
    return ch.send({ content, embeds: [embed], allowedMentions });
  }
  console.warn('[api] No JOINTNET_ALERT_WEBHOOK, WEBHOOK_JOINTNET or JOINTNET_ALERT_CHANNEL_ID set: report not delivered.');
}

// Staff must never be left wondering whether an accepted request was checked.
const failNotice = (p, why) => post(new EmbedBuilder().setColor(0x95a5a6).setTitle('⚠️ JointNet background check could not run')
  .setDescription(`${esc(why)}.\nRoblox: **${esc(p.robloxName ?? p.robloxId ?? '?')}**${p.discordTag ? `\nDiscord: ${esc(p.discordTag)} (\`${p.discordId}\`)` : ''}\nRun \`/background-check\` by hand.`)
  .setAuthor({ name: `JointNet · ${p.guildName ?? 'accepted request'}` }).setTimestamp());

async function report(p) {
  let rbx = null;
  for (let i = 0; ; i++) {
    try { rbx = await resolveRbx(p); break; }
    catch (err) {
      if (!(err instanceof roblox.RobloxUnavailable)) throw err;
      if (i >= 3) return failNotice(p, 'Roblox did not answer after several tries');
      await sleep([10_000, 30_000, 90_000][i]);
    }
  }
  if (!rbx) return failNotice(p, 'No Roblox account with that name or ID was found');

  if (p.discordId) links.set(p.discordId, { robloxId: rbx.Id, robloxName: rbx.Username, source: 'jointnet' });

  const extra = [`✅ Accepted in **${esc(p.guildName ?? 'JointNet')}**${p.reviewedByTag ? ` by ${esc(p.reviewedByTag)}` : ''}${p.discordTag ? `\nDiscord: ${esc(p.discordTag)} (\`${p.discordId}\`)` : ''}`];
  const { embed, severity } = await buildReport(rbx, { discordId: p.discordId, extraNotes: extra, flaggedGroupIds: sc.defaultFlaggedGroupIds() });
  embed.setAuthor({ name: 'JointNet · accepted request' });
  checked.mark({ discordId: p.discordId ?? null, robloxId: rbx.Id, severity, via: 'jointnet' });
  if (!config.jointnet.alwaysPost && severity === 'green') return;
  await post(embed, { ping: severity === 'red' });
}

routes['POST /api/jointnet/accepted'] = async (req, res, body) => {
  if (!config.jointnet.enabled) { res.writeHead(404); return res.end(); }
  if (!keyOk(req.headers['x-api-key'])) { res.writeHead(401); return res.end('unauthorized'); }
  if (!client) { res.writeHead(503, { 'Retry-After': '20' }); return res.end('starting'); }
  let p;
  try { p = JSON.parse(body); } catch { res.writeHead(400); return res.end('bad json'); }
  if (!p || (!p.robloxId && !p.robloxName)) { res.writeHead(400); return res.end('robloxId or robloxName required'); }
  res.writeHead(202, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: 'queued' }));
  report(p).catch(err => console.error('❌ jointnet report:', err.message));
};

module.exports = { setClient };
