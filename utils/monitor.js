// Join / leave / message / edit / delete logs, plus triggers for automatic background checks.
// Each server is handled by exactly one bot (see `bot:` in servers.config.js), so nothing is logged twice.
const { EmbedBuilder } = require('discord.js');
const lists = require('./lists');
const sc = require('./serverConfig');
const presence = require('./presence');
const autocheck = require('./autocheck');
const { deliver } = require('./deliver');
const { cut } = require('./text');

const COLORS = { blacklist: 0xe74c3c, watchlist: 0xe67e22, trusted: 0x2ecc71 };
const ICON = { blacklist: '🚩', watchlist: '🚩', trusted: '✅' };

// Remember what was just logged so catch-up and live events can't post the same thing twice.
const recent = new Set();
function once(id) {
  if (recent.has(id)) return false;
  recent.add(id);
  if (recent.size > 5000) recent.delete(recent.values().next().value);
  return true;
}

/** Should this message be logged? → { entry, listed } | null */
function classify(msg, conf) {
  if (!msg.guild || !msg.author || msg.author.bot) return null;
  if (conf.ignoreUsers.has(msg.author.id)) return null;
  const parentId = msg.channel?.isThread?.() ? msg.channel.parentId : null; // threads inherit their parent channel's rules
  const chIds = [msg.channelId, parentId].filter(Boolean);
  if (chIds.some(id => conf.isLogChannel(id) || conf.ignoreChannels.has(id))) return null;
  const entry = lists.get('discord', msg.author.id);
  const listed = Boolean(conf.events.listedUsers && entry && ['blacklist', 'watchlist'].includes(entry.list));
  const byMode = conf.events.messages === 'all' || (conf.events.messages === 'watched' && chIds.some(id => conf.watchedChannels.has(id)));
  return listed || byMode ? { entry, listed } : null;
}

function baseMessageEmbed(msg, c) {
  return new EmbedBuilder()
    .setColor(c.listed ? COLORS[c.entry.list] : 0x95a5a6)
    .setAuthor({ name: `${msg.author.tag} (${msg.author.id})`, iconURL: msg.author.displayAvatarURL() })
    .addFields({ name: 'Where', value: `#${msg.channel?.name ?? 'unknown'} · [Jump to message](${msg.url})` });
}

async function onJoin(member, conf, late = false) {
  try {
    if (!conf || conf.ignoreUsers.has(member.id)) return;
    presence.seen(member.guild, member.id);
    if (conf.events.joins && once(`join:${member.guild.id}:${member.id}:${member.joinedTimestamp}`)) {
      const entry = lists.get('discord', member.id);
      const embed = new EmbedBuilder()
        .setColor(entry ? COLORS[entry.list] ?? 0x95a5a6 : 0x3498db)
        .setTitle(entry ? (entry.list === 'trusted' ? '✅ Trusted user joined' : `🚩 Listed user joined (${entry.list})`) : '📥 Member joined')
        .setThumbnail(member.user.displayAvatarURL())
        .addFields(
          { name: 'User', value: `${member.user.tag}\n\`${member.id}\``, inline: true },
          { name: 'Account created', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`, inline: true },
          ...(late ? [{ name: 'Joined', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>`, inline: true }] : []),
        ).setTimestamp(late ? member.joinedTimestamp : undefined);
      if (entry) embed.addFields({ name: 'Reason on file', value: cut(entry.reason || 'None given', 1000) });
      await deliver(member.guild, conf, 'joins', embed, late);
    }
    if (conf.scan.onJoin) autocheck.maybeCheck(member, conf, 'join');
  } catch (err) { console.error('❌ join log:', err.message); }
}

async function onMessage(msg, conf, late = false) {
  try {
    if (!conf || !msg.guild || !msg.author || msg.author.bot || conf.ignoreUsers.has(msg.author.id)) return;
    presence.seen(msg.guild, msg.author.id);
    if (conf.scan.onMessage && msg.member) autocheck.maybeCheck(msg.member, conf, 'message');

    const c = classify(msg, conf);
    if (!c || !once(`msg:${msg.id}`)) return;
    const embed = baseMessageEmbed(msg, c)
      .setDescription(cut(msg.content || '*no text*', 3500))
      .setFooter({ text: c.listed ? `On ${c.entry.list}` : 'Message' })
      .setTimestamp(msg.createdTimestamp);
    if (msg.attachments.size) embed.addFields({ name: 'Attachments', value: cut(msg.attachments.map(a => a.url).join('\n'), 1000) });
    await deliver(msg.guild, conf, 'messages', embed, late);
  } catch (err) { console.error('❌ message log:', err.message); }
}

async function onEdit(oldMsg, newMsg, conf) {
  try {
    if (!conf?.events.edits || newMsg.partial || oldMsg.partial || oldMsg.content === newMsg.content) return;
    const c = classify(newMsg, conf);
    if (!c) return;
    const embed = baseMessageEmbed(newMsg, c).setTitle('✏️ Message edited')
      .addFields({ name: 'Before', value: cut(oldMsg.content || '*no text*', 1000) }, { name: 'After', value: cut(newMsg.content || '*no text*', 1000) })
      .setTimestamp();
    await deliver(newMsg.guild, conf, 'messages', embed);
  } catch (err) { console.error('❌ edit log:', err.message); }
}

async function onDelete(msg, conf) {
  try {
    if (!conf?.events.deletes || msg.partial) return;
    const c = classify(msg, conf);
    if (!c) return;
    const embed = baseMessageEmbed(msg, c).setTitle('🗑️ Message deleted')
      .setDescription(cut(msg.content || '*no text*', 3500)).setTimestamp();
    await deliver(msg.guild, conf, 'messages', embed);
  } catch (err) { console.error('❌ delete log:', err.message); }
}

/** role: 'main' | 'secondary'. Registers listeners that only act on servers assigned to this bot. */
function start(client, role = 'main') {
  const confOf = guild => sc.forGuild(guild.id, role);

  client.on('guildMemberAdd', member => onJoin(member, confOf(member.guild)));

  client.on('guildMemberRemove', async member => {
    try {
      const conf = confOf(member.guild);
      if (!conf) return;
      presence.left(member.guild.id, member.id);
      if (!conf.events.leaves || conf.ignoreUsers.has(member.id)) return;
      const entry = lists.get('discord', member.id);
      const embed = new EmbedBuilder()
        .setColor(entry ? COLORS[entry.list] ?? 0x95a5a6 : 0x7f8c8d)
        .setTitle(entry ? `${ICON[entry.list] ?? '🚩'} Listed user left (${entry.list})` : '📤 Member left')
        .setDescription(`${member.user.tag} \`${member.id}\``).setTimestamp();
      await deliver(member.guild, conf, 'leaves', embed);
    } catch (err) { console.error('❌ leave log:', err.message); }
  });

  // A verification bot (Bloxlink, RoVer, JointNet...) or a person sets a nickname → check the Roblox account in it.
  // Already-checked people are skipped immediately, so role changes etc. cost nothing.
  client.on('guildMemberUpdate', (oldM, newM) => {
    const conf = confOf(newM.guild);
    if (!conf?.scan.onNickname || !newM.nickname || newM.user.bot || conf.ignoreUsers.has(newM.id)) return;
    if (!oldM.partial && oldM.nickname === newM.nickname) return;
    autocheck.maybeCheck(newM, conf, 'nickname');
  });

  client.on('messageCreate', msg => { if (msg.guild) onMessage(msg, confOf(msg.guild)); });
  client.on('messageUpdate', (o, n) => { if (n.guild) onEdit(o, n, confOf(n.guild)); });
  client.on('messageDelete', msg => { if (msg.guild) onDelete(msg, confOf(msg.guild)); });
}

module.exports = { start, onJoin, onMessage, classify };
