const { SlashCommandBuilder } = require('discord.js');
const roblox = require('../utils/roblox');
const links = require('../utils/links');
const checked = require('../utils/checked');
const sc = require('../utils/serverConfig');
const { buildReport } = require('../utils/report');
const { isStaff, deny, replyOpts } = require('../utils/permissions');

/** Username or numeric ID → Roblox profile or null. Throws RobloxUnavailable if Roblox doesn't answer. */
async function resolveRoblox(input) {
  const q = input.trim();
  if (/^\d+$/.test(q)) {
    const byId = await roblox.getUserById(q);
    if (byId) return byId;
  }
  const hit = await roblox.getUserByName(q);
  return hit ? roblox.getUserById(hit.Id) : null;
}

module.exports = {
  resolveRoblox,
  data: new SlashCommandBuilder()
    .setName('background-check')
    .setDescription('Run a background check on a Roblox user (always runs, even if they were checked before)')
    .setContexts(0)
    .addStringOption(o => o.setName('user').setDescription('Roblox username or user ID').setRequired(true))
    .addUserOption(o => o.setName('discord').setDescription('Optional: their Discord user (checks the lists and links the accounts)')),

  async execute(interaction) {
    if (!isStaff(interaction.member)) return deny(interaction);
    await interaction.deferReply(replyOpts());

    const user = await resolveRoblox(interaction.options.getString('user', true));
    if (!user) return interaction.editReply('❌ Couldn\'t find that Roblox user.');

    const dUser = interaction.options.getUser('discord');
    const { embed, severity } = await buildReport(user, { discordId: dUser?.id, flaggedGroupIds: sc.flaggedGroupIds(interaction.guildId) });
    checked.mark({ discordId: dUser?.id ?? null, robloxId: user.Id, severity, guildId: interaction.guildId, via: 'manual' });
    if (dUser) links.set(dUser.id, { robloxId: user.Id, robloxName: user.Username, source: 'manual' });
    return interaction.editReply({ embeds: [embed] });
  },
};
