const { PermissionFlagsBits, MessageFlags } = require('discord.js');
const config = require('../config');

const memberId = m => m?.id ?? m?.user?.id ?? null;
const roleIds = m => (m?.roles?.cache ? [...m.roles.cache.keys()] : Array.isArray(m?.roles) ? m.roles : []);

/** Bot owner and server Administrators can always do everything. */
function isAdmin(member) {
  if (!member) return false;
  if (config.discord.ownerId && memberId(member) === config.discord.ownerId) return true;
  const p = member.permissions;
  return typeof p?.has === 'function' && p.has(PermissionFlagsBits.Administrator);
}

function isStaff(member) {
  if (!member) return false;
  if (isAdmin(member)) return true;
  const ids = config.discord.staffRoleIds;
  return ids.length > 0 && roleIds(member).some(r => ids.includes(r));
}

const deny = (interaction, text = 'You don\'t have permission to do that.') =>
  interaction.reply({ content: `🚫 ${text}`, flags: MessageFlags.Ephemeral });

/** Options for deferReply/reply on reports: private to the staff member unless REPORTS_EPHEMERAL=false */
const replyOpts = () => (config.reports.ephemeral ? { flags: MessageFlags.Ephemeral } : {});

module.exports = { isStaff, isAdmin, deny, replyOpts };
