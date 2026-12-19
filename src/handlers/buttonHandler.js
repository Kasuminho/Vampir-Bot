const { getServerConfig } = require('../data_manager');
const { handlePanelAndAttendanceButton } = require('./buttons/panelAndAttendanceButtons');
const { handleRecruitmentAndTransferButton } = require('./buttons/recruitmentAndTransferButtons');
const { handleBanButton } = require('./buttons/banButtons');
const { handleGuildPanelButton } = require('./buttons/guildPanelButtons');

const BUTTON_HANDLERS = [
  handlePanelAndAttendanceButton,
  handleRecruitmentAndTransferButton,
  handleBanButton,
  handleGuildPanelButton
];

/**
 * Roteador central de interações de botão (interaction.isButton()).
 */
async function handleButton(interaction, refreshServerStats) {
  const ctx = {
    config: getServerConfig(),
    guild: interaction.guild,
    customId: interaction.customId,
    refreshServerStats
  };

  for (const handler of BUTTON_HANDLERS) {
    const result = await handler(interaction, ctx);
    if (result !== false) {
      return result;
    }
  }

  return false;
}

module.exports = { handleButton };
