require('dotenv').config();
const config = require('./config');
const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Collection, REST, Routes, MessageFlags } = require('discord.js');

const db = require('./utils/db');
const catchup = require('./utils/catchup');
const sc = require('./utils/serverConfig');
const { RobloxUnavailable } = require('./utils/roblox');

// GuildMembers + MessageContent are privileged: enable them in the Developer Portal → Bot (for BOTH bots).
const INTENTS = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent];
const client = new Client({ intents: INTENTS });
client.commands = new Collection();

const commandJson = [];
for (const file of fs.readdirSync(path.join(__dirname, 'commands')).filter(f => f.endsWith('.js'))) {
  const cmd = require(path.join(__dirname, 'commands', file));
  if (!cmd?.data?.name) continue;
  client.commands.set(cmd.data.name, cmd);
  commandJson.push(cmd.data.toJSON());
}

client.once('clientReady', async () => {
  console.log(`✅ Logged in as ${client.user.tag}`);
  const rest = new REST({ version: '10' }).setToken(config.discord.token);
  try {
    if (config.discord.guildId) await rest.put(Routes.applicationGuildCommands(client.user.id, config.discord.guildId), { body: commandJson });
    else await rest.put(Routes.applicationCommands(client.user.id), { body: commandJson });
    console.log(`✅ Registered: ${commandJson.map(c => '/' + c.name).join(', ')}`);
  } catch (err) { console.error('❌ Failed to register commands:', err); }

  sc.logUnconfigured(client, 'Main bot');
  const monitor = require('./utils/monitor');
  const autocheck = require('./utils/autocheck');
  monitor.start(client, 'main');
  require('./utils/api').setClient(client); // JointNet requests are accepted from here on
  catchup.run(client, monitor, 'main')
    .catch(err => console.error('❌ catch-up (main):', err.message))
    .finally(() => { catchup.finish(); autocheck.startSweeps(client, 'main').catch(err => console.error('❌ sweep (main):', err.message)); });
  require('./utils/watcher').start(client);
});

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;
  const command = client.commands.get(interaction.commandName);
  if (!command) return;
  try { await command.execute(interaction, client); }
  catch (err) {
    const text = err instanceof RobloxUnavailable
      ? '⚠️ Roblox isn\'t answering right now, so I can\'t tell you anything reliable. Try again in a minute.'
      : '❌ Something went wrong.';
    if (!(err instanceof RobloxUnavailable)) console.error(`❌ /${interaction.commandName}:`, err);
    const msg = { content: text, flags: MessageFlags.Ephemeral };
    try { interaction.replied || interaction.deferred ? await interaction.followUp(msg) : await interaction.reply(msg); } catch {}
  }
});

client.on('error', err => console.error('❌ Discord client error:', err.message));
process.on('unhandledRejection', err => console.error('❌ Unhandled rejection:', err));

// ── Token 2: no slash commands, never replies. Handles the servers marked bot: 'secondary' in servers.config.js ──
async function startSecondary() {
  if (!config.secondary.enabled) return;
  const monitor = require('./utils/monitor');
  const autocheck = require('./utils/autocheck');
  const watchClient = new Client({ intents: INTENTS });
  watchClient.once('clientReady', () => {
    console.log(`✅ Secondary (watch-only) logged in as ${watchClient.user.tag}`);
    sc.logUnconfigured(watchClient, 'Secondary bot');
    monitor.start(watchClient, 'secondary');
    catchup.run(watchClient, monitor, 'secondary')
      .catch(err => console.error('❌ catch-up (secondary):', err.message))
      .finally(() => { catchup.finish(); autocheck.startSweeps(watchClient, 'secondary').catch(err => console.error('❌ sweep (secondary):', err.message)); });
  });
  watchClient.on('error', err => console.error('❌ Secondary client error:', err.message));
  try { await watchClient.login(config.secondary.token); }
  catch (err) { console.error('❌ Secondary bot login failed:', err.message); catchup.finish(); }
}

let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal}: saving and shutting down…`);
  try { await catchup.markOffline(); await require('./utils/send').flushAll(); await db.close(); } catch (err) { console.error('❌ shutdown:', err.message); }
  client.destroy();
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

(async () => {
  if (!config.discord.token) { console.error('❌ BOT_TOKEN is not set.'); process.exit(1); }
  await db.init();                                   // 1. load saved lists/settings FIRST
  require('./utils/api');                            // 2. register the JointNet route (answers 503 until Discord is up)
  require('./keep_alive').keepAlive();               // 3. only now open the HTTP port
  catchup.begin(config.secondary.enabled ? 2 : 1);
  await client.login(config.discord.token);
  await startSecondary();
})();
