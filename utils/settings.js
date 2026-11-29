// Per-server settings changed with /watch and /rwatch (stored in the database).
const db = require('./db');
const store = () => db.get('settings', { guilds: {} });

function forGuild(guildId) {
  const g = store().guilds;
  if (!g[guildId]) g[guildId] = { logChannelId: null, alertChannelId: null, webhookUrl: null, logAll: false, watchedChannels: [] };
  return g[guildId];
}
const save = () => db.save('settings');

module.exports = { forGuild, save };
