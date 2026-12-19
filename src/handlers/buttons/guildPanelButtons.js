const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, EmbedBuilder } = require('discord.js');
const { getGuilds } = require('../../data_manager');
const { renderOrUpdateGuildPanel } = require('../../guild_panel');
const { isStaffMember, parseHexColor } = require('../../utils/permissions');

async function handleGuildPanelButton(interaction, { config, guild, customId }) {
  // =========================================================================
  if (customId.startsWith('btn_gp_')) {
    const isStaff = isStaffMember(interaction.member, guild, config);

    // Identificar a guild alvo pelo customId
    let targetGuild = null;
    const allGuilds = getGuilds();

    if (customId.startsWith('btn_gp_edit_info_')) {
      const gId = customId.replace('btn_gp_edit_info_', '');
      targetGuild = allGuilds.find(g => g.id === gId);
    } else if (customId.startsWith('btn_gp_edit_vagas_')) {
      const gId = customId.replace('btn_gp_edit_vagas_', '');
      targetGuild = allGuilds.find(g => g.id === gId);
    } else if (customId.startsWith('btn_gp_refresh_')) {
      const gId = customId.replace('btn_gp_refresh_', '');
      targetGuild = allGuilds.find(g => g.id === gId);
    } else if (customId.startsWith('btn_gp_kick_')) {
      const gId = customId.replace('btn_gp_kick_', '');
      targetGuild = allGuilds.find(g => g.id === gId);
    } else if (customId.startsWith('btn_gp_ban_')) {
      const gId = customId.replace('btn_gp_ban_', '');
      targetGuild = allGuilds.find(g => g.id === gId);
    } else if (customId.startsWith('btn_gp_help_')) {
      const gId = customId.replace('btn_gp_help_', '');
      targetGuild = allGuilds.find(g => g.id === gId);
    }

    if (!targetGuild) {
      return interaction.reply({
        content: '❌ Guild não identificada no sistema da Coalizão.',
        ephemeral: true
      });
    }

    const isLeader = interaction.user.id === targetGuild.leaderId;
    const isOfficer = Array.isArray(targetGuild.officerIds) && targetGuild.officerIds.includes(interaction.user.id);

    if (!isStaff && !isLeader && !isOfficer) {
      return interaction.reply({
        content: `❌ **Acesso Negado:** Apenas o Líder e Oficiais da guild **[${targetGuild.tag}] ${targetGuild.name}** (ou Staff Geral) podem gerenciar este painel.`,
        ephemeral: true
      });
    }

    // 1. ATUALIZAR PAINEL IN-PLACE
    if (customId.startsWith('btn_gp_refresh_')) {
      await interaction.deferUpdate();
      await renderOrUpdateGuildPanel(guild, targetGuild);
      await interaction.followUp({
        content: `✅ Painel de Gestão da guild **[${targetGuild.tag}]** sincronizado com sucesso!`,
        ephemeral: true
      });
      return;
    }

    // 2. GUIA RÁPIDO DE COMANDOS DE LIDERANÇA
    if (customId.startsWith('btn_gp_help_')) {
      const helpEmbed = new EmbedBuilder()
        .setTitle(`📖 Comandos da Liderança / Leadership Commands ┃ [${targetGuild.tag}]`)
        .setDescription(
          `Comandos disponíveis / Available commands for **[${targetGuild.tag}] ${targetGuild.name}**:\n\n` +
          `### 👥 Membros & Staff / Members & Staff:\n` +
          `• \`/guild-staff acao:adicionar usuario:@member tag:${targetGuild.tag}\` — Add Officer / Nomear Oficial\n` +
          `• \`/guild-staff acao:remover usuario:@member tag:${targetGuild.tag}\` — Remove Officer / Remover Oficial\n` +
          `• \`/guild-staff acao:listar tag:${targetGuild.tag}\` — List Officers / Listar Oficiais\n` +
          `• \`/guild-callers acao:adicionar usuario:@member tag:${targetGuild.tag}\` — Add Shout Caller\n` +
          `• \`/guild-remover usuario:@member motivo:[reason] tag:${targetGuild.tag}\` — Kick from Guild / Remover Membro\n\n` +
          `### ⚖️ Moderação & Guild / Moderation & Settings:\n` +
          `• \`/solicitar-ban usuario:@user motivo:[reason] evidencias:[links]\` — Request Coalition Ban\n` +
          `• \`/editar-guild tag:${targetGuild.tag} [nova_tag] [cor] [descricao] [icone_url]\` — Edit Guild Info\n` +
          `• \`/painel-guild tag:${targetGuild.tag}\` — Refresh this Panel / Atualizar este Painel`
        )
        .setColor(parseHexColor(targetGuild.color))
        .setFooter({ text: 'Coalizão Blackout • Guild Management' });

      return interaction.reply({ embeds: [helpEmbed], ephemeral: true });
    }

    // 3. MODAL: EDITAR INFORMAÇÕES
    if (customId.startsWith('btn_gp_edit_info_')) {
      const modal = new ModalBuilder()
        .setCustomId(`modal_gp_edit_info_${targetGuild.id}`)
        .setTitle(`Edit / Editar: [${targetGuild.tag}] ${targetGuild.name}`.slice(0, 45));

      const inputNome = new TextInputBuilder()
        .setCustomId('nome')
        .setLabel('Nome da Guild / Guild Name')
        .setStyle(TextInputStyle.Short)
        .setValue(targetGuild.name || '')
        .setMaxLength(40)
        .setRequired(true);

      const inputTag = new TextInputBuilder()
        .setCustomId('tag')
        .setLabel('Tag (ex: NOM, DRK)')
        .setStyle(TextInputStyle.Short)
        .setValue(targetGuild.tag || '')
        .setMaxLength(8)
        .setRequired(true);

      const inputDescricao = new TextInputBuilder()
        .setCustomId('descricao')
        .setLabel('Descrição / Public Description')
        .setStyle(TextInputStyle.Paragraph)
        .setValue(targetGuild.description || '')
        .setMaxLength(400)
        .setRequired(false);

      const inputCor = new TextInputBuilder()
        .setCustomId('cor')
        .setLabel('Cor Hex / Hex Color (ex: #9B59B6)')
        .setStyle(TextInputStyle.Short)
        .setValue(targetGuild.color || '#9B59B6')
        .setMaxLength(7)
        .setRequired(false);

      const inputIcone = new TextInputBuilder()
        .setCustomId('icone')
        .setLabel('URL do Ícone / Icon URL (optional)')
        .setStyle(TextInputStyle.Short)
        .setValue(targetGuild.iconUrl || '')
        .setRequired(false);

      modal.addComponents(
        new ActionRowBuilder().addComponents(inputNome),
        new ActionRowBuilder().addComponents(inputTag),
        new ActionRowBuilder().addComponents(inputDescricao),
        new ActionRowBuilder().addComponents(inputCor),
        new ActionRowBuilder().addComponents(inputIcone)
      );

      return interaction.showModal(modal);
    }

    // 4. MODAL: GERENCIAR VAGAS & RECRUTAMENTO
    if (customId.startsWith('btn_gp_edit_vagas_')) {
      const modal = new ModalBuilder()
        .setCustomId(`modal_gp_edit_vagas_${targetGuild.id}`)
        .setTitle(`Slots / Vagas: [${targetGuild.tag}]`.slice(0, 45));

      const inputStatus = new TextInputBuilder()
        .setCustomId('status')
        .setLabel('Status (ABERTO/OPEN ou FECHADO/CLOSED)')
        .setStyle(TextInputStyle.Short)
        .setValue(targetGuild.recruitmentStatus === 'closed' ? 'FECHADO' : 'ABERTO')
        .setMaxLength(10)
        .setRequired(true);

      const inputVagas = new TextInputBuilder()
        .setCustomId('vagas')
        .setLabel('Vagas / Open Slots (ex: 5, 10, 0)')
        .setStyle(TextInputStyle.Short)
        .setValue(targetGuild.vacancies !== undefined && targetGuild.vacancies !== null ? String(targetGuild.vacancies) : '5')
        .setMaxLength(10)
        .setRequired(true);

      const inputRequisitos = new TextInputBuilder()
        .setCustomId('requisitos')
        .setLabel('Requisitos / Recruitment Requirements')
        .setStyle(TextInputStyle.Paragraph)
        .setValue(targetGuild.recruitmentNotes || '')
        .setPlaceholder('Ex: PvP focus, Lv 50+, Geena attendance...')
        .setMaxLength(350)
        .setRequired(false);

      modal.addComponents(
        new ActionRowBuilder().addComponents(inputStatus),
        new ActionRowBuilder().addComponents(inputVagas),
        new ActionRowBuilder().addComponents(inputRequisitos)
      );

      return interaction.showModal(modal);
    }

    // 5. MODAL: REMOVER MEMBRO DA GUILD
    if (customId.startsWith('btn_gp_kick_')) {
      const modal = new ModalBuilder()
        .setCustomId(`modal_gp_kick_${targetGuild.id}`)
        .setTitle(`Kick / Remover: [${targetGuild.tag}]`.slice(0, 45));

      const inputUser = new TextInputBuilder()
        .setCustomId('usuario')
        .setLabel('Discord ID ou @menção / @mention')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Ex: 123456789012345678 or @player')
        .setRequired(true);

      const inputMotivo = new TextInputBuilder()
        .setCustomId('motivo')
        .setLabel('Motivo / Reason')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('Ex: Inactivity, misconduct, left guild...')
        .setRequired(true);

      modal.addComponents(
        new ActionRowBuilder().addComponents(inputUser),
        new ActionRowBuilder().addComponents(inputMotivo)
      );

      return interaction.showModal(modal);
    }

    // 6. MODAL: SOLICITAR BANIMENTO DA COALIZÃO
    if (customId.startsWith('btn_gp_ban_')) {
      const modal = new ModalBuilder()
        .setCustomId(`modal_gp_ban_${targetGuild.id}`)
        .setTitle(`Request Ban / Ban: [${targetGuild.tag}]`.slice(0, 45));

      const inputUser = new TextInputBuilder()
        .setCustomId('usuario')
        .setLabel('Discord ID ou @menção / @mention')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Ex: 123456789012345678 or @user')
        .setRequired(true);

      const inputMotivo = new TextInputBuilder()
        .setCustomId('motivo')
        .setLabel('Motivo / Detailed Reason')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('Ex: Betrayal, scam, rule breaking...')
        .setRequired(true);

      const inputEvidencias = new TextInputBuilder()
        .setCustomId('evidencias')
        .setLabel('Provas / Evidence Links (Optional)')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('Paste screenshot/video links...')
        .setRequired(false);

      modal.addComponents(
        new ActionRowBuilder().addComponents(inputUser),
        new ActionRowBuilder().addComponents(inputMotivo),
        new ActionRowBuilder().addComponents(inputEvidencias)
      );

      return interaction.showModal(modal);
    }
  }

  return false;
}

module.exports = { handleGuildPanelButton };
