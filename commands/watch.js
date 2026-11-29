const { SlashCommandBuilder, ChannelType, MessageFlags } = require('discord.js');
const settings = require('../utils/settings');
const sc = require('../utils/serverConfig');
const { isStaff, deny } = require('../utils/permissions');

const eph = { flags: MessageFlags.Ephemeral };
const textChan = o => o.setName('channel').setDescription('Channel').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true);
const WEBHOOK_RE = /^https:\/\/(?:(?:canary|ptb)\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d{17,20}\/[\w-]{60,80}$/;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('watch')
    .setDescription('Join logs and channel monitoring for this server')
    .setContexts(0)
    .addSubcommand(s => s.setName('set-log').setDescription('Post logs in this channel (replaces a webhook set earlier)').addChannelOption(textChan))
    .addSubcommand(s => s.setName('add-channel').setDescription('Log every message from a channel').addChannelOption(textChan))
    .addSubcommand(s => s.setName('remove-channel').setDescription('Stop logging a channel').addChannelOption(textChan))
    .addSubcommand(s => s.setName('set-webhook').setDescription('Send logs to a webhook (can be in another server; replaces a log channel set earlier)')
      .addStringOption(o => o.setName('url').setDescription('Discord webhook URL').setRequired(true)))
    .addSubcommand(s => s.setName('clear-webhook').setDescription('Stop using the webhook'))
    .addSubcommand(s => s.setName('log-all').setDescription('Log every message in every channel the bot can see')
      .addBooleanOption(o => o.setName('enabled').setDescription('On or off').setRequired(true)))
    .addSubcommand(s => s.setName('status').setDescription('Show the effective setup for this server')),

  async execute(interaction) {
    if (!isStaff(interaction.member)) return deny(interaction);
    const cfg = settings.forGuild(interaction.guildId);
    const sub = interaction.options.getSubcommand();
    const ch = ['status', 'set-webhook', 'clear-webhook', 'log-all'].includes(sub) ? null : interaction.options.getChannel('channel', true);
    const conf = sc.forGuild(interaction.guildId, 'any');
    const warn = !conf ? '\n⚠️ This server isn\'t in `servers.config.js`, so the bot ignores it while `onlyConfigured` is true.' : '';

    if (sub === 'set-webhook') {
      const url = interaction.options.getString('url', true).trim();
      if (!WEBHOOK_RE.test(url)) return interaction.reply({ content: '❌ That doesn\'t look like a Discord webhook URL.', ...eph });
      cfg.webhookUrl = url; cfg.logChannelId = null; settings.save();
      return interaction.reply({ content: `✅ Webhook saved. Logs from this server now go there.${warn}`, ...eph });
    }
    if (sub === 'clear-webhook') { cfg.webhookUrl = null; settings.save(); return interaction.reply({ content: '✅ Webhook removed.', ...eph }); }
    if (sub === 'log-all') {
      cfg.logAll = interaction.options.getBoolean('enabled', true); settings.save();
      const pinned = conf && conf.events.messages !== 'all' && cfg.logAll;
      return interaction.reply({ content: (cfg.logAll ? '✅ Logging **every** message in this server.' : '✅ Back to the configured message mode.') +
        (pinned ? '\n⚠️ `servers.config.js` sets `events.messages` on this server itself, which wins over this command.' : '') + warn, ...eph });
    }
    if (sub === 'set-log') { cfg.logChannelId = ch.id; cfg.webhookUrl = null; settings.save(); return interaction.reply({ content: `✅ Logs will go to ${ch}.${warn}`, ...eph }); }
    if (sub === 'add-channel') {
      if (!cfg.watchedChannels.includes(ch.id)) cfg.watchedChannels.push(ch.id);
      settings.save();
      return interaction.reply({ content: `✅ Now logging messages in ${ch}.${conf?.target('messages') ? '' : ' No destination yet: use `/watch set-log` or `/watch set-webhook`.'}${warn}`, ...eph });
    }
    if (sub === 'remove-channel') {
      cfg.watchedChannels = cfg.watchedChannels.filter(id => id !== ch.id);
      settings.save();
      return interaction.reply({ content: `✅ Stopped logging ${ch}.`, ...eph });
    }

    // status
    const dest = type => { const t = conf?.target(type); return t?.url ? 'webhook' : t?.channelId ? `<#${t.channelId}>` : 'none'; };
    return interaction.reply({ content: [
      `**Place:** ${conf?.country ? `${conf.country.name} (${conf.region.name})` : 'not in servers.config.js'}${conf ? ` · handled by the **${conf.bot}** bot` : ''}`,
      `**Joins →** ${dest('joins')} · **Messages →** ${dest('messages')} · **Checks →** ${dest('checks')}`,
      `**Messages mode:** ${conf?.events.messages ?? 'n/a'} · **Log all (/watch):** ${cfg.logAll ? 'on' : 'off'}`,
      `**Watched channels:** ${conf?.watchedChannels.size ? [...conf.watchedChannels].map(id => `<#${id}>`).join(', ') : 'none'}`,
      conf ? `**Auto-check:** join ${conf.scan.onJoin ? 'on' : 'off'} · nickname ${conf.scan.onNickname ? 'on' : 'off'} · message ${conf.scan.onMessage ? 'on' : 'off'} · sweep ${conf.scan.existingMembers ? 'on' : 'off'} · posting: ${conf.scan.post}` : null,
      warn.trim() || null,
    ].filter(Boolean).join('\n'), ...eph });
  },
};
