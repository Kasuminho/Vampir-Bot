const { getGuilds } = require('../../data_manager');

function isScarlet2Server(serverName) {
  const s = (serverName || '').toLowerCase();
  return s.includes('scarlet') || s.includes('1');
}

function getLeaderRoleIdForGuild(serverOrTag, config) {
  const guildObj = getGuilds().find(g => g.tag?.toUpperCase() === (serverOrTag || '').toUpperCase());
  const srv = guildObj?.server || serverOrTag;
  return isScarlet2Server(srv)
    ? (config.roles.liderScarlet2 || config.roles.lider)
    : (config.roles.liderRust2 || config.roles.lider);
}

function getOfficerRoleIdForGuild(serverOrTag, config) {
  const guildObj = getGuilds().find(g => g.tag?.toUpperCase() === (serverOrTag || '').toUpperCase());
  const srv = guildObj?.server || serverOrTag;
  return isScarlet2Server(srv)
    ? (config.roles.oficialScarlet2 || config.roles.oficial)
    : (config.roles.oficialRust2 || config.roles.oficial);
}

async function getAuditorioChannel(guild, config) {
  if (config?.channels?.auditorio) {
    const ch = await guild.channels.fetch(config.channels.auditorio).catch(() => null);
    if (ch) return ch;
  }
  const channels = await guild.channels.fetch().catch(() => null);
  if (!channels) return null;
  return channels.find(c => c && c.isVoiceBased() && (c.name.toLowerCase().includes('auditório') || c.name.toLowerCase().includes('auditorio'))) || null;
}

/**
 * Retorna todos os canais de gestão/liderança de uma guilda (aprovações e validação-geena)
 */
async function getGuildLeadershipChannels(guild, targetGuild) {
  const channels = [];

  // 1. Canal de aprovações
  let chAprov = null;
  if (targetGuild.approvalsChannelId) {
    chAprov = await guild.channels.fetch(targetGuild.approvalsChannelId).catch(() => null);
  }
  if (!chAprov && targetGuild.categoryId) {
    const allChannels = await guild.channels.fetch().catch(() => null);
    if (allChannels) {
      chAprov = allChannels.find(c => c && c.parentId === targetGuild.categoryId && c.name.includes('aprov'));
    }
  }
  if (chAprov) channels.push(chAprov);

  // 2. Canal de validação Geena
  let chValid = null;
  if (targetGuild.attendanceValidationChannelId) {
    chValid = await guild.channels.fetch(targetGuild.attendanceValidationChannelId).catch(() => null);
  }
  if (!chValid && targetGuild.categoryId) {
    const allChannels = await guild.channels.fetch().catch(() => null);
    if (allChannels) {
      chValid = allChannels.find(c => c && c.parentId === targetGuild.categoryId && c.name.includes('valid'));
    }
  }
  if (chValid) channels.push(chValid);

  return channels;
}

module.exports = {
  isScarlet2Server,
  getLeaderRoleIdForGuild,
  getOfficerRoleIdForGuild,
  getAuditorioChannel,
  getGuildLeadershipChannels
};
