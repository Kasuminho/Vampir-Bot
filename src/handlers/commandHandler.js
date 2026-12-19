const { getServerConfig } = require('../data_manager');
const { handleGuildManagementCommand } = require('./commands/guildManagementCommands');
const { handlePanelAndVoiceCommand } = require('./commands/panelAndVoiceCommands');
const { handleBossAndWarCommand } = require('./commands/bossAndWarCommands');
const { handleAttendanceCommand } = require('./commands/attendanceCommands');

const DOMAIN_HANDLERS = [
  handleGuildManagementCommand,
  handlePanelAndVoiceCommand,
  handleBossAndWarCommand,
  handleAttendanceCommand
];

/**
 * Roteador central de Slash Commands por domínio.
 */
async function handleCommand(interaction, refreshServerStats) {
  const ctx = {
    config: getServerConfig(),
    guild: interaction.guild,
    member: interaction.member,
    commandName: interaction.commandName,
    refreshServerStats
  };

  for (const domainHandler of DOMAIN_HANDLERS) {
    const result = await domainHandler(interaction, ctx);
    if (result !== false) {
      return result;
    }
  }

  return false;
}

module.exports = { handleCommand };
