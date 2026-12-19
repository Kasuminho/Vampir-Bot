const { getServerConfig } = require('../data_manager');
const { handleRecruitmentAndTransferModal } = require('./modals/recruitmentAndTransferModals');
const { handleGuildPanelModal } = require('./modals/guildPanelModals');

const MODAL_HANDLERS = [
  handleRecruitmentAndTransferModal,
  handleGuildPanelModal
];

/**
 * Roteador central de submissões de formulário modal (interaction.isModalSubmit()).
 */
async function handleModal(interaction) {
  const ctx = {
    config: getServerConfig(),
    guild: interaction.guild,
    customId: interaction.customId
  };

  for (const handler of MODAL_HANDLERS) {
    const result = await handler(interaction, ctx);
    if (result !== false) {
      return result;
    }
  }

  return false;
}

module.exports = { handleModal };
