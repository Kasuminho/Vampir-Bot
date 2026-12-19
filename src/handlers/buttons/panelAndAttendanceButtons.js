const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, EmbedBuilder, Colors, MessageFlags } = require('discord.js');
const { getGuilds } = require('../../data_manager');
const { renderOrUpdateBossPanel } = require('../../boss_manager');
const { renderOrUpdateVoicePanel } = require('../../voice_panel');
const { renderOrUpdatePresencePanel, handleValidationDecision, getUserAttendanceSummary, getMemberGuild } = require('../../attendance_manager');
const { createAuthResponse } = require('../../services/overlayService');

async function handlePanelAndAttendanceButton(interaction, { guild, customId }) {
  // --- ATUALIZAR PAINEL DE BOSS TIMERS ---
  if (customId === 'btn_refresh_boss_panel') {
    await interaction.deferUpdate();
    await renderOrUpdateBossPanel(guild, interaction.channel);
    return;
  }

  // --- ATUALIZAR PAINEL DE MONITORAMENTO DE VOZ ---
  if (customId === 'btn_refresh_voice_panel') {
    await interaction.deferUpdate();
    await renderOrUpdateVoicePanel(guild, interaction.channel);
    return;
  }

  // --- BOTÃO DE ACESSO AO OVERLAY TÁTICO ---
  if (customId === 'btn_get_overlay') {
    const res = createAuthResponse(interaction.member);
    if (!res.success) {
      return interaction.reply({ content: res.message, ephemeral: true });
    }
    return interaction.reply({ embeds: res.embeds, components: res.components, flags: MessageFlags.Ephemeral });
  }

  // --- BOTÃO INICIAR CHECK-IN DE GEENA ---
  if (customId === 'btn_start_checkin') {
    const guildsList = getGuilds();
    const userGuild = getMemberGuild(guildsList, interaction.member);

    if (!userGuild) {
      return interaction.reply({
        content: '❌ **Acesso Negado / Access Denied:** Apenas membros com cargo de uma guilda da Coalizão podem marcar presença! / Only Coalition guild members can check in.',
        ephemeral: true
      });
    }

    const embedGuide = new EmbedBuilder()
      .setTitle('📸 Check-in Geena (PT / EN)')
      .setDescription(
        `Olá / Hello <@${interaction.user.id}>! Guild: **[${userGuild.tag}] ${userGuild.name}**\n\n` +
        `### ⌨️ Comando / Command:\n` +
        `\`\`\`\n/presenca print:[anexe seu print / attach screenshot]\n\`\`\`\n` +
        `🇧🇷 **PT-BR:** Basta anexar o print! Por padrão conta como **Titular**. Se for Piloto, preencha \`dono:\` marcando o dono da conta.\n` +
        `🇺🇸 **EN:** Just attach your screenshot! Defaults to **Main**. If piloting someone else's account, fill \`dono:\` tagging the account owner.\n\n` +
        `💡 *Se der "Comando desatualizado", pressione **Ctrl + R** no Discord. / Press **Ctrl + R** if Discord shows outdated command.*`
      )
      .setColor(Colors.Green)
      .setFooter({ text: 'Coalizão Vampir • Check-in de Geena' });

    return interaction.reply({ embeds: [embedGuide], ephemeral: true });
  }

  // --- BOTÃO CONSULTAR MINHAS PRESENÇAS ---
  if (customId === 'btn_my_attendance') {
    const summary = getUserAttendanceSummary(interaction.user.id);
    const recentLines = summary.recentEvents.length > 0
      ? summary.recentEvents.map(e => `• **${e.eventName}** (<t:${Math.floor(new Date(e.validatedAt || e.createdAt).getTime() / 1000)}:d>) ${e.isPilot ? '*(🎮 Piloto)*' : '*(🛡️ Titular)*'}`).join('\n')
      : '*Nenhum evento registrado ainda.*';

    const embedMyAtt = new EmbedBuilder()
      .setTitle(`📊 Minhas Presenças ┃ ${interaction.user.username}`)
      .setDescription(
        `Resumo pessoal das suas presenças validadas nos Bosses de Geena:\n\n` +
        `🔥 **Total de Presenças Confirmadas:** \`${summary.total}\`\n` +
        `🛡️ **Como Titular:** \`${summary.asTitular}\`\n` +
        `🎯 **Recebidas via Piloto:** \`${summary.asPilot}\`\n` +
        `🎮 **Vezes que você pilotou:** \`${summary.timesPiloting}\`\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `### 🕒 Últimos Bosses Validados:\n${recentLines}`
      )
      .setColor(Colors.DarkGold)
      .setThumbnail(interaction.user.displayAvatarURL())
      .setFooter({ text: 'Atualizado em tempo real' })
      .setTimestamp();

    return interaction.reply({ embeds: [embedMyAtt], ephemeral: true });
  }

  // --- ATUALIZAR PAINEL DE PRESENÇAS ---
  if (customId === 'btn_refresh_attendance_panel') {
    await interaction.deferUpdate();
    await renderOrUpdatePresencePanel(guild, interaction.channel);
    return;
  }

  // --- APROVAÇÃO DE PRESENÇA PELA LIDERANÇA ---
  if (customId.startsWith('btn_appr_att_')) {
    const submissionId = customId.replace('btn_appr_att_', '');
    await handleValidationDecision(interaction, submissionId, 'approved');
    return;
  }

  // --- REJEIÇÃO DE PRESENÇA (ABRE MODAL) ---
  if (customId.startsWith('btn_rejt_att_')) {
    const submissionId = customId.replace('btn_rejt_att_', '');
    const modal = new ModalBuilder()
      .setCustomId(`modal_reject_att_${submissionId}`)
      .setTitle('Rejeitar Presença');

    const inputMotivo = new TextInputBuilder()
      .setCustomId('motivo_rejeicao')
      .setLabel('Motivo da Rejeição:')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Ex: Print fora de hora, jogador ausente na luta, print sem nick...')
      .setRequired(true)
      .setMaxLength(300);

    modal.addComponents(new ActionRowBuilder().addComponents(inputMotivo));
    await interaction.showModal(modal);
    return;
  }


  return false;
}

module.exports = { handlePanelAndAttendanceButton };
