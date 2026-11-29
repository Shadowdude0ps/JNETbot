const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const roblox = require('../utils/roblox');
const lists = require('../utils/lists');
const { resolveRoblox } = require('./background-check');
const { isStaff, deny } = require('../utils/permissions');
const { esc } = require('../utils/text');

const LIST_CHOICES = [
  { name: 'Blacklist', value: 'blacklist' },
  { name: 'Watchlist', value: 'watchlist' },
  { name: 'Trusted', value: 'trusted' },
];
const listOpt = o => o.setName('list').setDescription('Which list').setRequired(true).addChoices(...LIST_CHOICES);
const reasonOpt = o => o.setName('reason').setDescription('Why they are on the list').setMaxLength(500);
const eph = { flags: MessageFlags.Ephemeral };
const replaced = prev => (prev ? ` (was on **${prev.list}**)` : '');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('list')
    .setDescription('Manage Roblox / Discord / group lists')
    .setContexts(0)
    .addSubcommand(s => s.setName('add-roblox').setDescription('Add a Roblox user to a list')
      .addStringOption(o => o.setName('user').setDescription('Roblox username or ID').setRequired(true))
      .addStringOption(listOpt).addStringOption(reasonOpt))
    .addSubcommand(s => s.setName('add-discord').setDescription('Add a Discord user to a list')
      .addUserOption(o => o.setName('user').setDescription('Discord user').setRequired(true))
      .addStringOption(listOpt).addStringOption(reasonOpt))
    .addSubcommand(s => s.setName('add-group').setDescription('Add a Roblox group to a list')
      .addStringOption(o => o.setName('group_id').setDescription('Group ID (number in its URL)').setRequired(true))
      .addStringOption(listOpt).addStringOption(reasonOpt))
    .addSubcommand(s => s.setName('remove-roblox').setDescription('Remove a Roblox user')
      .addStringOption(o => o.setName('user').setDescription('Roblox username or ID').setRequired(true)))
    .addSubcommand(s => s.setName('remove-discord').setDescription('Remove a Discord user')
      .addUserOption(o => o.setName('user').setDescription('Discord user').setRequired(true)))
    .addSubcommand(s => s.setName('remove-group').setDescription('Remove a Roblox group')
      .addStringOption(o => o.setName('group_id').setDescription('Group ID').setRequired(true)))
    .addSubcommand(s => s.setName('view').setDescription('Show list entries')
      .addStringOption(o => o.setName('list').setDescription('Filter by list').addChoices(...LIST_CHOICES))
      .addStringOption(o => o.setName('type').setDescription('Filter by type').addChoices(
        { name: 'Roblox users', value: 'roblox' }, { name: 'Discord users', value: 'discord' }, { name: 'Groups', value: 'group' })))
    .addSubcommand(s => s.setName('audit').setDescription('Who changed the lists recently')),

  async execute(interaction) {
    if (!isStaff(interaction.member)) return deny(interaction);
    const sub = interaction.options.getSubcommand();
    const by = interaction.user.id;

    if (sub === 'add-roblox') {
      await interaction.deferReply(eph);
      const u = await resolveRoblox(interaction.options.getString('user', true));
      if (!u) return interaction.editReply('❌ Couldn\'t find that Roblox user.');
      const list = interaction.options.getString('list', true);
      const prev = lists.add('roblox', u.Id, { name: u.Username, list, reason: interaction.options.getString('reason') ?? '', addedBy: by });
      return interaction.editReply(`✅ **${esc(u.Username)}** (\`${u.Id}\`) added to **${list}**${replaced(prev)}.`);
    }
    if (sub === 'add-discord') {
      const u = interaction.options.getUser('user', true);
      const list = interaction.options.getString('list', true);
      const prev = lists.add('discord', u.id, { name: u.tag, list, reason: interaction.options.getString('reason') ?? '', addedBy: by });
      return interaction.reply({ content: `✅ ${u} added to **${list}**${replaced(prev)}.`, ...eph });
    }
    if (sub === 'add-group') {
      await interaction.deferReply(eph);
      const id = interaction.options.getString('group_id', true).trim();
      const g = await roblox.getGroupById(id);
      if (!g) return interaction.editReply('❌ Couldn\'t find that group. Use the number from its URL.');
      const list = interaction.options.getString('list', true);
      const prev = lists.add('group', g.id, { name: g.name, list, reason: interaction.options.getString('reason') ?? '', addedBy: by });
      return interaction.editReply(`✅ Group **${esc(g.name)}** (\`${g.id}\`) added to **${list}**${replaced(prev)}.`);
    }
    if (sub === 'remove-roblox') {
      await interaction.deferReply(eph);
      const raw = interaction.options.getString('user', true).trim();
      if (/^\d+$/.test(raw) && lists.get('roblox', raw)) { // numeric ID already on a list: no need to ask Roblox
        const e = lists.get('roblox', raw); lists.remove('roblox', raw, by);
        return interaction.editReply(`✅ Removed **${esc(e.name)}**.`);
      }
      const u = await resolveRoblox(raw);
      if (!u) return interaction.editReply('❌ Couldn\'t find that Roblox user.');
      return interaction.editReply(lists.remove('roblox', u.Id, by) ? `✅ Removed **${esc(u.Username)}**.` : 'That user isn\'t on any list.');
    }
    if (sub === 'remove-discord') {
      const u = interaction.options.getUser('user', true);
      return interaction.reply({ content: lists.remove('discord', u.id, by) ? `✅ Removed ${u}.` : 'That user isn\'t on any list.', ...eph });
    }
    if (sub === 'remove-group') {
      const id = interaction.options.getString('group_id', true).trim();
      return interaction.reply({ content: lists.remove('group', id, by) ? '✅ Group removed.' : 'That group isn\'t on any list.', ...eph });
    }
    if (sub === 'audit') {
      const rows = lists.recentChanges(15);
      if (!rows.length) return interaction.reply({ content: 'No list changes recorded yet.', ...eph });
      const lines = rows.map(r => `<t:${Math.floor(r.at / 1000)}:R> **${r.action}** ${r.type} ${esc(r.name ?? r.id)} \`${r.id}\` · ${r.prevList && r.prevList !== r.list ? `${r.prevList} → ` : ''}${r.list} · by ${r.by ? `<@${r.by}>` : 'system'}`);
      return interaction.reply({ embeds: [new EmbedBuilder().setTitle('Recent list changes').setDescription(lines.join('\n').slice(0, 4000))], ...eph });
    }

    // view
    const rows = lists.all({ list: interaction.options.getString('list'), type: interaction.options.getString('type') });
    if (!rows.length) return interaction.reply({ content: 'Nothing on those lists yet.', ...eph });
    const icon = { roblox: '🎮', discord: '💬', group: '👥' };
    const lines = rows.slice(0, 40).map(e => `${icon[e.type]} **${esc(e.name)}** \`${e.id}\` · ${e.list}${e.reason ? ` · ${esc(e.reason)}` : ''}`);
    const embed = new EmbedBuilder().setTitle(`Lists (${rows.length})`).setDescription(lines.join('\n').slice(0, 4000))
      .setFooter({ text: rows.length > 40 ? `Showing newest 40 of ${rows.length}` : 'Newest first' });
    return interaction.reply({ embeds: [embed], ...eph });
  },
};
