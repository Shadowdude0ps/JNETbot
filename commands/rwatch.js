const { SlashCommandBuilder, ChannelType, MessageFlags } = require('discord.js');
const roblox = require('../utils/roblox');
const watcher = require('../utils/watcher');
const settings = require('../utils/settings');
const { resolveRoblox } = require('./background-check');
const { isStaff, deny } = require('../utils/permissions');
const { esc } = require('../utils/text');

const eph = { flags: MessageFlags.Ephemeral };
const MAX_USERS = 25, MAX_GROUPS = 10; // per server

module.exports = {
  data: new SlashCommandBuilder()
    .setName('rwatch')
    .setDescription('Get alerts when watched Roblox users join groups or watched groups get new members')
    .setContexts(0)
    .addSubcommand(s => s.setName('channel').setDescription('Where this server\'s alerts are posted')
      .addChannelOption(o => o.setName('channel').setDescription('Channel').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)))
    .addSubcommand(s => s.setName('user-add').setDescription('Watch a Roblox user\'s group joins')
      .addStringOption(o => o.setName('user').setDescription('Roblox username or ID').setRequired(true)))
    .addSubcommand(s => s.setName('user-remove').setDescription('Stop watching a Roblox user')
      .addStringOption(o => o.setName('user').setDescription('Roblox username or ID').setRequired(true)))
    .addSubcommand(s => s.setName('group-add').setDescription('Watch a group for new members')
      .addStringOption(o => o.setName('group_id').setDescription('Group ID').setRequired(true)))
    .addSubcommand(s => s.setName('group-remove').setDescription('Stop watching a group')
      .addStringOption(o => o.setName('group_id').setDescription('Group ID').setRequired(true)))
    .addSubcommand(s => s.setName('view').setDescription('Show what this server is watching')),

  async execute(interaction) {
    if (!isStaff(interaction.member)) return deny(interaction);
    const sub = interaction.options.getSubcommand();
    const gid = interaction.guildId;
    const s = watcher.store();
    const mine = o => Object.entries(o).filter(([, v]) => v.guilds?.[gid]);
    const alertNote = () => (settings.forGuild(gid).alertChannelId ? '' : ' No channel set for this server: use `/rwatch channel` (otherwise alerts go to the configured watch webhook, if any).');

    if (sub === 'channel') {
      const ch = interaction.options.getChannel('channel', true);
      settings.forGuild(gid).alertChannelId = ch.id; settings.save();
      return interaction.reply({ content: `✅ Alerts for this server will go to ${ch}.`, ...eph });
    }
    if (sub === 'view') {
      const u = mine(s.users).map(([id, v]) => `🎮 ${esc(v.name)} \`${id}\``);
      const g = mine(s.groups).map(([id, v]) => `👥 ${esc(v.name)} \`${id}\`${v.over ? ' (over size limit, paused)' : ''}`);
      return interaction.reply({ content: [...u, ...g].join('\n') || 'Nothing watched yet.', ...eph });
    }

    await interaction.deferReply(eph);
    if (sub === 'user-add' || sub === 'user-remove') {
      const raw = interaction.options.getString('user', true).trim();
      if (sub === 'user-remove' && /^\d+$/.test(raw) && s.users[raw]?.guilds?.[gid]) { // already known by ID: no Roblox call needed
        delete s.users[raw].guilds[gid];
        if (!Object.keys(s.users[raw].guilds).length) delete s.users[raw];
        watcher.save(); return interaction.editReply('✅ Stopped watching that user.');
      }
      const u = await resolveRoblox(raw);
      if (!u) return interaction.editReply('❌ Couldn\'t find that Roblox user.');
      if (sub === 'user-remove') {
        const cur = s.users[u.Id];
        if (!cur?.guilds?.[gid]) return interaction.editReply(`This server wasn't watching **${esc(u.Username)}**.`);
        delete cur.guilds[gid];
        if (!Object.keys(cur.guilds).length) delete s.users[u.Id];
        watcher.save(); return interaction.editReply(`✅ Stopped watching **${esc(u.Username)}**.`);
      }
      if (!s.users[u.Id]?.guilds?.[gid] && mine(s.users).length >= MAX_USERS) return interaction.editReply(`❌ Limit of ${MAX_USERS} watched users per server.`);
      const cur = s.users[u.Id] ?? (s.users[u.Id] = { name: u.Username, groups: null, guilds: {} });
      cur.guilds[gid] = 1; watcher.save();
      return interaction.editReply(`✅ Watching **${esc(u.Username)}**. A baseline is taken on the next round, then you get alerts for new groups.${alertNote()}`);
    }

    const id = interaction.options.getString('group_id', true).trim();
    if (sub === 'group-remove') {
      const cur = s.groups[id];
      if (!cur?.guilds?.[gid]) return interaction.editReply('This server wasn\'t watching that group.');
      delete cur.guilds[gid];
      if (!Object.keys(cur.guilds).length) delete s.groups[id];
      watcher.save(); return interaction.editReply('✅ Stopped watching that group.');
    }
    const g = await roblox.getGroupById(id);
    if (!g) return interaction.editReply('❌ Couldn\'t find that group.');
    if (g.memberCount > watcher.MAX_GROUP_MEMBERS) return interaction.editReply(`❌ Groups over ${watcher.MAX_GROUP_MEMBERS.toLocaleString()} members aren't supported for new-member alerts (this one has ${g.memberCount.toLocaleString()}).`);
    if (!s.groups[g.id]?.guilds?.[gid] && mine(s.groups).length >= MAX_GROUPS) return interaction.editReply(`❌ Limit of ${MAX_GROUPS} watched groups per server.`);
    const cur = s.groups[g.id] ?? (s.groups[g.id] = { name: g.name, members: null, count: null, guilds: {} });
    cur.guilds[gid] = 1; watcher.save();
    return interaction.editReply(`✅ Watching **${esc(g.name)}** for new members.${alertNote()}`);
  },
};
