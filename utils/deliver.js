// Sends an embed to wherever this server's config says that kind of event goes.
const send = require('./send');

const warned = new Set();

/** type: 'joins' | 'leaves' | 'messages' | 'checks' | 'status' ... or an array = first one with a destination */
async function deliver(guild, conf, type, embed, late = false) {
  const types = [].concat(type);
  embed.setFooter({ text: [embed.data.footer?.text, late ? '⏪ missed while offline' : null, `from ${guild.name}${conf.country ? ` · ${conf.country.name}` : ''}`].filter(Boolean).join(' · ') });
  const t = types.map(x => conf.target(x)).find(Boolean);
  if (t?.url) return send.sendWebhook(t.url, { embeds: [embed] });
  if (t?.channelId) {
    const ch = await guild.channels.fetch(t.channelId).catch(() => null);
    if (ch?.isTextBased()) return ch.send({ embeds: [embed] });
  }
  const k = `${guild.id}:${types[0]}`;
  if (!warned.has(k)) { warned.add(k); console.warn(`[deliver] No destination for "${types[0]}" in ${guild.name}: set a webhook in servers.config.js or use /watch set-log.`); }
}

module.exports = { deliver };
