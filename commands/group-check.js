const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const roblox = require('../utils/roblox');
const lists = require('../utils/lists');
const { isStaff, deny, replyOpts } = require('../utils/permissions');
const { esc } = require('../utils/text');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const TIME_BUDGET_MS = 13 * 60_000; // Discord only lets us edit the reply for 15 minutes

module.exports = {
  data: new SlashCommandBuilder()
    .setName('group-check')
    .setDescription('Check every member of a Roblox group against your lists')
    .setContexts(0)
    .addStringOption(o => o.setName('group_id').setDescription('Group ID (number in its URL)').setRequired(true))
    .addIntegerOption(o => o.setName('max_members').setDescription('Stop after this many members (default 2000, max 50000)').setMinValue(100).setMaxValue(50000)),

  async execute(interaction) {
    if (!isStaff(interaction.member)) return deny(interaction);
    await interaction.deferReply(replyOpts());
    const id = interaction.options.getString('group_id', true).trim();
    const max = interaction.options.getInteger('max_members') ?? 2000;
    const group = await roblox.getGroupById(id);
    if (!group) return interaction.editReply('❌ Couldn\'t find that group.');

    const hits = [];
    const deadline = Date.now() + TIME_BUDGET_MS;
    let scanned = 0, cursor = '', stopped = null, lastEdit = 0;
    while (scanned < max) {
      if (Date.now() > deadline) { stopped = 'time limit'; break; }
      let page;
      try { page = await roblox.getGroupMembersPage(id, cursor); }
      catch (err) { if (err instanceof roblox.RobloxUnavailable) { stopped = 'Roblox stopped answering'; break; } throw err; }
      for (const m of page.users) {
        scanned++;
        const e = lists.get('roblox', m.id);
        if (e && e.list !== 'trusted') hits.push(`${e.list === 'blacklist' ? '🔴' : '🟠'} **${esc(m.name)}** \`${m.id}\` · ${e.list}${e.reason ? ` · ${esc(e.reason)}` : ''}`);
      }
      if (!page.next) break;
      cursor = page.next;
      if (Date.now() - lastEdit > 5000) {
        lastEdit = Date.now();
        interaction.editReply(`⏳ Scanning **${esc(group.name)}**… ${scanned.toLocaleString()} members checked, ${hits.length} hit(s).`).catch(() => {});
      }
      await sleep(400);
    }

    let text = ''; let shown = 0;
    for (const h of hits) { if (text.length + h.length + 1 > 3900) break; text += (text ? '\n' : '') + h; shown++; }
    const embed = new EmbedBuilder()
      .setTitle(`Group check: ${group.name}`)
      .setURL(`https://www.roblox.com/communities/${id}`)
      .setColor(hits.length ? 0xe74c3c : stopped ? 0x95a5a6 : 0x2ecc71)
      .setDescription(text || (stopped ? '⚠️ No listed users found in the part that was scanned.' : '✅ No listed users found.'))
      .setFooter({ text: `${scanned.toLocaleString()} of ${group.memberCount?.toLocaleString() ?? '?'} members scanned${stopped ? ` · stopped early (${stopped})` : ''}${shown < hits.length ? ` · showing ${shown} of ${hits.length} hits` : ''}` })
      .setTimestamp();
    return interaction.editReply({ content: '', embeds: [embed] });
  },
};
