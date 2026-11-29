const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const roblox = require('../utils/roblox');
const sc = require('../utils/serverConfig');
const { gather, assess } = require('../utils/report');
const { isStaff, deny, replyOpts } = require('../utils/permissions');
const { esc } = require('../utils/text');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('bulk-check')
    .setDescription('Background-check up to 30 Roblox users at once')
    .setContexts(0)
    .addStringOption(o => o.setName('users').setDescription('Usernames separated by spaces, commas or new lines').setRequired(true)),

  async execute(interaction) {
    if (!isStaff(interaction.member)) return deny(interaction);
    await interaction.deferReply(replyOpts());
    const names = [...new Set(interaction.options.getString('users', true).split(/[\s,]+/).filter(Boolean))].slice(0, 30);
    const found = await roblox.getUsersByNames(names); // throws if Roblox is down: better than "everyone not found"
    const foundNames = new Set(found.map(f => f.requested.toLowerCase()));
    const missing = names.filter(n => !foundNames.has(n.toLowerCase()));
    const flaggedGroupIds = sc.flaggedGroupIds(interaction.guildId);

    const lines = [];
    for (const u of found) {
      try {
        const profile = await roblox.getUserById(u.Id);
        if (!profile) { lines.push(`⚪ **${esc(u.Username)}** \`${u.Id}\` · profile not available`); continue; }
        const a = assess(profile, await gather(profile, { full: false }), { flaggedGroupIds });
        const icon = { red: '🔴', orange: '🟠', green: '🟢' }[a.severity];
        lines.push(`${icon} **${esc(u.Username)}** \`${u.Id}\`${a.tags.length ? ' · ' + a.tags.join(' · ') : ''}`);
      } catch (err) {
        if (!(err instanceof roblox.RobloxUnavailable)) throw err;
        lines.push(`⚠️ **${esc(u.Username)}** \`${u.Id}\` · couldn't check (Roblox not answering)`);
      }
    }
    const embed = new EmbedBuilder().setTitle(`Bulk check (${found.length}/${names.length} found)`)
      .setDescription((lines.join('\n') || 'No users found.').slice(0, 4000)).setTimestamp();
    if (missing.length) embed.addFields({ name: 'Not found', value: esc(missing.join(', ')).slice(0, 1000) });
    return interaction.editReply({ embeds: [embed] });
  },
};
