const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Colors,
  PermissionFlagsBits
} = require('discord.js');
const { getGuilds, saveGuilds, getServerConfig } = require('./data_manager');

function parseHexColor(colorStr) {
  if (!colorStr) return Colors.Purple;
  try {
    const cleanHex = colorStr.replace('#', '').trim();
    const parsed = parseInt(cleanHex, 16);
    return isNaN(parsed) ? Colors.Purple : parsed;
  } catch {
    return Colors.Purple;
  }
}

/**
 * Constrói o Embed e as Linhas de Ação para o Painel de Gestão da Guilda
 */
async function buildGuildManagementEmbed(discordGuild, g) {
  let memberCount = 0;
  try {
    await discordGuild.members.fetch().catch(() => {});
    const role = await discordGuild.roles.fetch(g.roleId);
    if (role) memberCount = role.members.size;
  } catch {
    memberCount = 0;
  }

  const officers = (g.officerIds && g.officerIds.length > 0)
    ? g.officerIds.map(id => `<@${id}>`).join(' • ')
    : '*Nenhum / None*';

  const callers = (g.callerIds && g.callerIds.length > 0)
    ? g.callerIds.map(id => `<@${id}>`).join(' • ')
    : '*Nenhum / None*';

  const isClosed = g.recruitmentStatus === 'closed';
  const statusRecrutamento = isClosed
    ? '🔴 **FECHADO / CLOSED**'
    : '🟢 **ABERTO / OPEN**';

  const vagasStr = (g.vacancies !== undefined && g.vacancies !== null && String(g.vacancies).trim() !== '')
    ? `\`${g.vacancies} slots\``
    : '`Aberto / Unlimited`';

  const embed = new EmbedBuilder()
    .setTitle(`🛡️ PAINEL DA GUILD / GUILD PANEL ┃ [${g.tag}] ${g.name}`)
    .setDescription(
      `🇧🇷 Central de controle exclusiva para a **Liderança & Oficiais** de **[${g.tag}] ${g.name}**.\n` +
      `🇺🇸 Management hub for **Leaders & Officers** of **[${g.tag}] ${g.name}**.`
    )
    .setColor(parseHexColor(g.color))
    .addFields(
      { name: '👑 Líder / Leader', value: `<@${g.leaderId}>`, inline: true },
      { name: '👥 Membros / Members', value: `\`${memberCount}\``, inline: true },
      { name: '🏷️ Tag', value: `\`[${g.tag}]\``, inline: true },
      { name: '🎖️ Oficiais / Officers', value: officers, inline: false },
      { name: '🗣️ Shout Callers', value: callers, inline: false },
      { name: '🚪 Recrutamento / Status', value: statusRecrutamento, inline: true },
      { name: '📊 Vagas / Slots', value: vagasStr, inline: true },
      { name: '🎨 Cor / Color', value: `\`${g.color || '#9B59B6'}\``, inline: true },
      { name: '📝 Descrição / Description', value: g.description ? `*${g.description}*` : '*Nenhuma / None*', inline: false }
    );

  if (g.recruitmentNotes && g.recruitmentNotes.trim().length > 0) {
    embed.addFields({
      name: '💬 Requisitos / Requirements',
      value: `*${g.recruitmentNotes}*`,
      inline: false
    });
  }

  embed.addFields({
    name: '⚡ Ações Rápidas / Quick Actions',
    value:
      '• **✏️ Editar / Edit:** Nome, tag, descrição, cor e ícone / Name, tag, description, color & icon.\n' +
      '• **👥 Vagas / Slots:** Abrir/fechar recrutamento e vagas / Open/close recruitment & slots.\n' +
      '• **👢 Remover / Kick:** Remove jogador da guilda / Remove member from guild.\n' +
      '• **🔨 Ban / Request Ban:** Solicita banimento na Coalizão / Request Coalition ban.\n' +
      '• **📖 Comandos / Commands:** Lista de comandos de liderança / Leadership commands list.',
    inline: false
  });

  if (g.iconUrl && typeof g.iconUrl === 'string' && g.iconUrl.startsWith('http')) {
    try {
      embed.setThumbnail(g.iconUrl);
    } catch {}
  }

  embed
    .setFooter({ text: `ID: ${g.id} • Server: ${g.server || 'Coalizão'} • Guild Management` })
    .setTimestamp();

  // Botões Linha 1: Gestão Básica
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn_gp_edit_info_${g.id}`)
      .setLabel('✏️ Editar / Edit')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`btn_gp_edit_vagas_${g.id}`)
      .setLabel('👥 Vagas / Slots')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`btn_gp_refresh_${g.id}`)
      .setLabel('🔄 Atualizar / Refresh')
      .setStyle(ButtonStyle.Secondary)
  );

  // Botões Linha 2: Membros & Moderação
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn_gp_kick_${g.id}`)
      .setLabel('👢 Remover / Kick')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`btn_gp_ban_${g.id}`)
      .setLabel('🔨 Solicitar Ban')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`btn_gp_help_${g.id}`)
      .setLabel('📖 Comandos / Help')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embed, rows: [row1, row2] };
}

/**
 * Renderiza ou atualiza o Painel de Gestão no canal de aprovações da guilda
 */
async function renderOrUpdateGuildPanel(discordGuild, targetGuild) {
  if (!targetGuild?.approvalsChannelId) {
    console.warn(`[GUILD-PANEL] Guild [${targetGuild?.tag}] não possui approvalsChannelId configurado.`);
    return null;
  }

  let channel = null;
  try {
    channel = await discordGuild.channels.fetch(targetGuild.approvalsChannelId);
  } catch (err) {
    console.warn(`[GUILD-PANEL] Não foi possível carregar o canal de aprovações de [${targetGuild.tag}]:`, err.message);
    return null;
  }

  if (!channel) return null;

  const { embed, rows } = await buildGuildManagementEmbed(discordGuild, targetGuild);

  let panelMessage = null;
  if (targetGuild.managementPanelMessageId) {
    panelMessage = await channel.messages.fetch(targetGuild.managementPanelMessageId).catch(() => null);
  }

  // Se não tem ID salvo, busca nas mensagens fixadas para evitar duplicatas
  if (!panelMessage) {
    try {
      const pinnedMessages = await channel.messages.fetchPinned().catch(() => null);
      if (pinnedMessages) {
        panelMessage = pinnedMessages.find(m =>
          m.author.id === discordGuild.client.user.id &&
          m.embeds.some(e => e.title?.includes('PAINEL DE GESTÃO') || e.title?.includes('GUILD PANEL'))
        );
      }
    } catch {}
  }

  if (panelMessage) {
    await panelMessage.edit({ embeds: [embed], components: rows }).catch(err => {
      console.warn(`[GUILD-PANEL] Falha ao editar painel existente de [${targetGuild.tag}]:`, err.message);
    });
    if (targetGuild.managementPanelMessageId !== panelMessage.id) {
      targetGuild.managementPanelMessageId = panelMessage.id;
      const allGuilds = getGuilds();
      const idx = allGuilds.findIndex(g => g.id === targetGuild.id);
      if (idx !== -1) {
        allGuilds[idx] = targetGuild;
        saveGuilds(allGuilds);
      }
    }
    return panelMessage;
  }

  // Cria nova mensagem e fixa no topo
  panelMessage = await channel.send({ embeds: [embed], components: rows }).catch(err => {
    console.error(`[GUILD-PANEL] Erro ao enviar painel de [${targetGuild.tag}]:`, err);
    return null;
  });

  if (panelMessage) {
    await panelMessage.pin().catch(() => {});
    targetGuild.managementPanelMessageId = panelMessage.id;
    const allGuilds = getGuilds();
    const idx = allGuilds.findIndex(g => g.id === targetGuild.id);
    if (idx !== -1) {
      allGuilds[idx] = targetGuild;
      saveGuilds(allGuilds);
    }
  }

  return panelMessage;
}

/**
 * Atualiza os painéis de gestão de todas as guildas cadastradas
 */
async function renderAllGuildPanels(discordGuild) {
  const allGuilds = getGuilds();
  console.log(`[GUILD-PANEL] Sincronizando painéis de gestão para ${allGuilds.length} guildas...`);
  for (const g of allGuilds) {
    try {
      await renderOrUpdateGuildPanel(discordGuild, g);
    } catch (err) {
      console.warn(`[GUILD-PANEL] Erro ao sincronizar painel da guild [${g.tag}]:`, err.message);
    }
  }
  console.log('[GUILD-PANEL] Todos os painéis de gestão foram sincronizados!');
}

module.exports = {
  buildGuildManagementEmbed,
  renderOrUpdateGuildPanel,
  renderAllGuildPanels
};
