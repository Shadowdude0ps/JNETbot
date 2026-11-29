const { SlashCommandBuilder } = require('discord.js');
const autocheck = require('../utils/autocheck');
const { isStaff, deny, replyOpts } = require('../utils/permissions');
const { esc } = require('../utils/text');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('nick-check')
    .setDescription('Background-check the Roblox account in a member\'s server nickname (always runs)')
    .setContexts(0)
    .addUserOption(o => o.setName('member').setDescription('Server member').setRequired(true)),

  async execute(interaction) {
    if (!isStaff(interaction.member)) return deny(interaction);
    await interaction.deferReply(replyOpts());
    const member = interaction.options.getMember('member');
    if (!member) return interaction.editReply('❌ That person isn\'t in this server.');
    const res = await autocheck.manual(member);
    if (!res) return interaction.editReply(`❌ ${member} has no nickname I can read a Roblox username from.`);
    if (!res.rbx) return interaction.editReply(`❌ Couldn't find a Roblox account for \`${esc(res.parsed.name ?? res.parsed.id)}\` (from nickname \`${esc(member.nickname)}\`).`);
    return interaction.editReply({ embeds: [res.embed] });
  },
};
