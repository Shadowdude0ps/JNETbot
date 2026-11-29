const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const checked = require('../utils/checked');
const links = require('../utils/links');
const { resolveRoblox } = require('./background-check');
const { isStaff, deny } = require('../utils/permissions');
const { esc } = require('../utils/text');

const eph = { flags: MessageFlags.Ephemeral };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('checked')
    .setDescription('The "checked once" memory: people already checked are not checked again automatically')
    .setContexts(0)
    .addSubcommand(s => s.setName('stats').setDescription('How many people have been checked'))
    .addSubcommand(s => s.setName('status').setDescription('Has this person been checked?')
      .addUserOption(o => o.setName('discord').setDescription('Discord user').setRequired(true)))
    .addSubcommand(s => s.setName('clear').setDescription('Forget a person so they are checked again next time')
      .addUserOption(o => o.setName('discord').setDescription('Discord user'))
      .addStringOption(o => o.setName('roblox').setDescription('Roblox username or ID'))),

  async execute(interaction) {
    if (!isStaff(interaction.member)) return deny(interaction);
    const sub = interaction.options.getSubcommand();

    if (sub === 'stats') {
      const s = checked.stats();
      return interaction.reply({ content: `**Checked once:** ${s.discord} Discord users · ${s.roblox} Roblox accounts\n🔴 ${s.red} red · 🟠 ${s.orange} orange · 🟢 ${s.green} green`, ...eph });
    }
    if (sub === 'status') {
      const u = interaction.options.getUser('discord', true);
      const link = links.get(u.id);
      return interaction.reply({ content: `${u}: ${checked.has(u.id) ? '✅ already checked' : '⏳ not checked yet'}${link ? `\nLinked Roblox: **${esc(link.robloxName)}** (\`${link.robloxId}\`, ${link.source ?? 'jointnet'})` : ''}`, ...eph });
    }

    const d = interaction.options.getUser('discord');
    const r = interaction.options.getString('roblox');
    if (!d && !r) return interaction.reply({ content: 'Give a Discord user and/or a Roblox name.', ...eph });
    await interaction.deferReply(eph);
    let robloxId = null;
    if (r) {
      const u = await resolveRoblox(r);
      if (!u) return interaction.editReply('❌ Couldn\'t find that Roblox user.');
      robloxId = u.Id;
    }
    const n = checked.clear({ discordId: d?.id ?? null, robloxId });
    return interaction.editReply(n ? `✅ Cleared ${n} record(s). They'll be checked again the next time they join, speak or change nickname.` : 'They weren\'t in the checked list.');
  },
};
