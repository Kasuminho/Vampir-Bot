const crypto = require('crypto');
const { Colors, EmbedBuilder, ChannelType, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const banRepo = require('../../database/ban_repo');
const { getGuilds, findGuildsByLeaderId } = require('../../data_manager');
const { renderRecruitmentPanel } = require('../../recruitment_panel');
const { renderOrUpdateGuildPanel, renderAllGuildPanels } = require('../../guild_panel');
const { renderOrUpdateTransferPanel } = require('../../transfer_panel');
const { isMasterAdmin, isStaffMember, memberHasLeaderRole, memberHasOfficerRole } = require('../../utils/permissions');
const { getAuditorioChannel } = require('./guildHelpers');

async function handlePanelAndVoiceCommand(interaction, { config, guild, member, commandName }) {
  // --- /ajuda ---
  if (commandName === 'ajuda') {
    const helpEmbed = new EmbedBuilder()
      .setTitle('🩸 VAMPIR BOT — CENTRAL DE AJUDA & COMANDOS')
      .setDescription(
        'Este bot gerencia a arquitetura de acesso **Zero-Trust**, recrutamento e rastreamento de Bosses de **Vampir**.\n\n' +
        '### 👑 Comandos da Staff & Lideranças:\n' +
        '• `/mover-auditorio [ignorar_afk] [destino]` — Puxa todos em voz para o Auditório.\n' +
        '• `/criar-guild [nome] [tag] [lider] [descricao] [cor] [icone]`\n' +
        '• `/painel-recrutamento` • `/listar-guilds` • `/criar-palco [nome]`\n\n' +
        '### 🏰 Comandos das Lideranças de Guild:\n' +
        '• `/editar-guild [tag] [cor] [descricao] [icone_url]`\n' +
        '• `/guild-staff [acao] [usuario] [tag]`\n' +
        '• `/guild-callers [acao] [usuario] [tag]` — Nomeia até 2 Shout Callers da guild.\n' +
        '• `/guild-remover [usuario] [motivo] [tag]` — Remove/desliga um jogador da sua guild.\n\n' +
        '### 🐉 Cronograma de Bosses (Geena & Mapa):\n' +
        '• `/boss-respawn [boss] [horario]` — Agenda respawn (ex: `18:30` ou `45m`).\n' +
        '• `/boss-morto [boss] [respawn]` — Marca como derrotado.\n' +
        '• `/boss-vivo [boss]` — Marca como vivo no mapa.\n' +
        '• `/boss-painel` — Sincroniza o painel de timers.\n\n' +
        '### 💎 Sistema de DKP & Presença:\n' +
        '• `/presenca [evento] [dkp_manual] [motivo]` — Computa DKP de todos no Auditório (Líderes/Staff).\n' +
        '• `/dkp [usuario]` — Consulta o saldo pessoal ou de outro membro.\n' +
        '• `/dkp-ranking` — Exibe os Top membros com maior pontuação de DKP.\n\n' +
        '### 🛡️ Níveis de Segurança:\n' +
        '1. **Visitante:** Só enxerga canal de boas-vindas e recrutamento.\n' +
        '2. **Player Validado:** Aprovado pela liderança de um clã, desbloqueia canais da comunidade.\n' +
        '3. **Líder de Guild:** Acesso à Cúpula de Líderes e gestão das aplicações da sua própria legião.'
      )
      .setColor(Colors.DarkRed)
      .setFooter({ text: 'Vampir Bot • Segurança e Gestão de Comunidades' });

    return interaction.reply({ embeds: [helpEmbed], ephemeral: true });
  }

  // --- /criar-palco ---
  if (commandName === 'criar-palco') {
    await interaction.deferReply({ ephemeral: true });

    const nomeInput = interaction.options.getString('nome') || 'Boss Geena';
    const isCommunity = guild.features.includes('COMMUNITY');

    if (!isCommunity) {
      return interaction.editReply(
        '⚠️ **Recurso de Comunidade Necessário no Servidor!**\n\n' +
        'No Discord, canais de palco oficiais (*Stage Channels*) exigem que o servidor tenha a função de **Comunidade** ativada.\n\n' +
        '**Como ativar em 30 segundos:**\n' +
        '1. Clique no nome do servidor (seta no topo) ➔ **Configurações do Servidor**\n' +
        '2. No menu lateral, clique em **Ativar Comunidade** ➔ Começar\n' +
        '3. Em Canal de Regras, marque `#📌・regras-e-diretrizes` e no de Notificações marque `#📊・logs-do-bot` ➔ Concluir!\n\n' +
        '*Obs: O canal de voz `🎙️・Auditório ┃ Boss Geena` já está configurado no modo palestra!*'
      );
    }

    try {
      const catComunidadeId = config?.categories?.comunidade;
      const stageChannel = await guild.channels.create({
        name: `🎭・Palco ┃ ${nomeInput}`,
        type: ChannelType.GuildStageVoice,
        parent: catComunidadeId,
        permissionOverwrites: [
          { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: config.roles.validado, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect], deny: [PermissionFlagsBits.RequestToSpeak] },
          { id: config.roles.lider, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.RequestToSpeak] },
          { id: config.roles.staff, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.MuteMembers, PermissionFlagsBits.MoveMembers] }
        ]
      });

      return interaction.editReply(`✅ **Canal de Palco criado com sucesso:** <#${stageChannel.id}>!`);
    } catch (err) {
      return interaction.editReply(`❌ Erro ao criar canal de palco: ${err.message}`);
    }
  }

  // --- /mover-auditorio ---
  if (commandName === 'mover-auditorio') {
    await interaction.deferReply({ ephemeral: false });

    const isStaffOrLeader = interaction.member.permissions.has(PermissionFlagsBits.Administrator) ||
      interaction.member.permissions.has(PermissionFlagsBits.MoveMembers) ||
      (config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff)) ||
      memberHasLeaderRole(interaction.member, config) ||
      memberHasOfficerRole(interaction.member, config);

    if (!isStaffOrLeader) {
      return interaction.editReply('❌ Você não tem permissão para mover membros.');
    }

    const ignorarAfk = interaction.options.getBoolean('ignorar_afk') ?? true;
    const destinoOption = interaction.options.getChannel('destino');

    let targetChannel = destinoOption;

    if (!targetChannel) {
      targetChannel = await getAuditorioChannel(guild, config);
    }

    if (!targetChannel || (targetChannel.type !== ChannelType.GuildVoice && targetChannel.type !== ChannelType.GuildStageVoice)) {
      return interaction.editReply('❌ Canal de destino (Auditório) não encontrado ou não é um canal de voz/palco.');
    }

    try {
      await guild.members.fetch();
    } catch {}

    const afkChannelId = config?.channels?.vozAfk || null;
    const membersToMove = [];
    let alreadyInChannel = 0;
    let afkCount = 0;

    for (const [_, member] of guild.members.cache) {
      const voiceChannel = member.voice?.channel;
      if (!voiceChannel) continue;

      if (voiceChannel.id === targetChannel.id) {
        alreadyInChannel++;
        continue;
      }

      const isAfkChannel = voiceChannel.id === afkChannelId ||
        voiceChannel.name.toLowerCase().includes('afk') ||
        voiceChannel.name.toLowerCase().includes('ausente');

      if (ignorarAfk && isAfkChannel) {
        afkCount++;
        continue;
      }

      membersToMove.push(member);
    }

    if (membersToMove.length === 0) {
      return interaction.editReply(
        `🎙️ **Nenhum membro precisava ser movido!**\n` +
        `• Já presentes em <#${targetChannel.id}>: **${alreadyInChannel}**\n` +
        (afkCount > 0 ? `• Sala AFK (ignorados): **${afkCount}**` : '')
      );
    }

    await interaction.editReply(`🎙️ Movendo **${membersToMove.length}** membros para <#${targetChannel.id}>...`);

    let movedCount = 0;
    let failCount = 0;

    for (const member of membersToMove) {
      try {
        await member.voice.setChannel(targetChannel.id);
        movedCount++;
        await new Promise(r => setTimeout(r, 150));
      } catch (err) {
        failCount++;
      }
    }

    const embedResult = new EmbedBuilder()
      .setTitle('🎙️ Convocação Geral para o Auditório')
      .setDescription(
        `Membros em canais de voz foram transferidos para o canal oficial de comando da raid!\n\n` +
        `• 📍 **Canal de Destino:** <#${targetChannel.id}>\n` +
        `• 👥 **Membros Movidos:** **${movedCount}**\n` +
        (alreadyInChannel > 0 ? `• 🟢 **Já estavam presentes:** **${alreadyInChannel}**\n` : '') +
        (ignorarAfk && afkCount > 0 ? `• 💤 **Mantidos na sala AFK:** **${afkCount}**\n` : '') +
        (failCount > 0 ? `• ⚠️ **Falhas/Impedidos:** **${failCount}**\n` : '') +
        `• 👑 **Comando acionado por:** <@${interaction.user.id}>`
      )
      .setColor(Colors.Green)
      .setTimestamp();

    return interaction.editReply({ content: null, embeds: [embedResult] });
  }

  // --- /painel-recrutamento ---
  if (commandName === 'painel-recrutamento') {
    await interaction.deferReply({ ephemeral: true });
    if (!config || !config.channels || !config.channels.recrutamento) {
      return interaction.editReply('Erro: Canal de recrutamento não encontrado nas configurações.');
    }

    const chRecrutamento = await guild.channels.fetch(config.channels.recrutamento);
    await renderRecruitmentPanel(guild, chRecrutamento);

    if (config?.channels?.transferencia) {
      guild.channels.fetch(config.channels.transferencia).then(ch => {
        if (ch) renderOrUpdateTransferPanel(guild, ch);
      }).catch(() => {});
    }

    return interaction.editReply('✅ Painéis de recrutamento e transferência atualizados com sucesso!');
  }

  // --- /painel-transferencia ---
  if (commandName === 'painel-transferencia') {
    await interaction.deferReply({ ephemeral: true });
    if (!config || !config.channels || !config.channels.transferencia) {
      return interaction.editReply('Erro: Canal de transferência não encontrado nas configurações.');
    }

    const chTransferencia = await guild.channels.fetch(config.channels.transferencia);
    await renderOrUpdateTransferPanel(guild, chTransferencia);

    return interaction.editReply('✅ Central oficial de transferências atualizada com sucesso com todas as legiões ativas!');
  }

  // --- /painel-guild ---
  if (commandName === 'painel-guild') {
    await interaction.deferReply({ ephemeral: true });

    const tagInput = interaction.options.getString('tag');
    const allGuilds = getGuilds();

    const isStaff = isStaffMember(interaction.member, guild, config);

    // Se informou 'all' ou 'todas' e é staff, atualiza todas
    if (tagInput && (tagInput.toLowerCase() === 'all' || tagInput.toLowerCase() === 'todas')) {
      if (!isStaff) {
        return interaction.editReply('❌ Apenas a Staff pode sincronizar todas as guildas simultaneamente.');
      }
      await renderAllGuildPanels(guild);
      return interaction.editReply(`✅ Painéis de Gestão sincronizados para todas as **${allGuilds.length}** guildas ativas!`);
    }

    let targetGuild = null;
    if (tagInput) {
      targetGuild = allGuilds.find(g => g.tag.toLowerCase() === tagInput.toLowerCase().trim());
      if (!targetGuild) {
        return interaction.editReply(`❌ Nenhuma guild encontrada com a tag **${tagInput}**.`);
      }
    } else {
      // Tenta achar a guild liderada pelo usuário
      const myGuilds = allGuilds.filter(g =>
        g.leaderId === interaction.user.id || (Array.isArray(g.officerIds) && g.officerIds.includes(interaction.user.id))
      );
      if (myGuilds.length === 1) {
        targetGuild = myGuilds[0];
      } else if (myGuilds.length > 1) {
        return interaction.editReply(`⚠️ Você lidera mais de uma guild (${myGuilds.map(g => `\`[${g.tag}]\``).join(', ')}). Especifique a tag no parâmetro \`tag:\`.`);
      } else if (isStaff) {
        // Staff executou sem tag: sincroniza todas!
        await renderAllGuildPanels(guild);
        return interaction.editReply(`✅ Como Staff, sincronizou os Painéis de Gestão de todas as **${allGuilds.length}** guildas!`);
      } else {
        return interaction.editReply('❌ Você não é Líder nem Oficial de nenhuma guild cadastrada.');
      }
    }

    const isLeader = interaction.user.id === targetGuild.leaderId;
    const isOfficer = Array.isArray(targetGuild.officerIds) && targetGuild.officerIds.includes(interaction.user.id);

    if (!isStaff && !isLeader && !isOfficer) {
      return interaction.editReply(`❌ Você não tem permissão para gerenciar o painel de **[${targetGuild.tag}] ${targetGuild.name}**.`);
    }

    const panelMsg = await renderOrUpdateGuildPanel(guild, targetGuild);
    if (!panelMsg) {
      return interaction.editReply(`❌ Não foi possível publicar ou encontrar o canal de aprovações de **[${targetGuild.tag}]**.`);
    }

    return interaction.editReply(`✅ Painel de Gestão da guilda **[${targetGuild.tag}] ${targetGuild.name}** atualizado com sucesso em <#${targetGuild.approvalsChannelId}>!`);
  }

  // --- /solicitar-ban ---
  if (commandName === 'solicitar-ban') {
    const isStaff = isStaffMember(member, guild, config);
    const isLider = memberHasLeaderRole(member, config);
    const isOficial = memberHasOfficerRole(member, config);

    if (!isStaff && !isLider && !isOficial) {
      return interaction.reply({
        content: '❌ **Permissão Negada:** Apenas a Staff e a Liderança das guildas podem solicitar banimentos.',
        ephemeral: true
      });
    }

    const targetUser = interaction.options.getUser('usuario');
    const motivo = interaction.options.getString('motivo');
    const evidencias = interaction.options.getString('evidencias');

    if (!targetUser) {
      return interaction.reply({
        content: '❌ Usuário inválido ou não encontrado.',
        ephemeral: true
      });
    }

    if (targetUser.id === interaction.user.id) {
      return interaction.reply({
        content: '❌ Você não pode solicitar o banimento de si mesmo.',
        ephemeral: true
      });
    }

    if (targetUser.id === interaction.client.user.id) {
      return interaction.reply({
        content: '❌ Você não pode solicitar o banimento do próprio bot.',
        ephemeral: true
      });
    }

    if (isMasterAdmin(targetUser.id, null, guild)) {
      return interaction.reply({
        content: '❌ Você não pode solicitar o banimento do Administrador Geral / Dono da Coalizão.',
        ephemeral: true
      });
    }

    await interaction.deferReply({ ephemeral: true });

    const chatLideresChannelId = config?.channels?.chatLideres;
    const chLideres = chatLideresChannelId ? await guild.channels.fetch(chatLideresChannelId).catch(() => null) : null;

    if (!chLideres) {
      return interaction.editReply(`❌ Canal de liderança não encontrado no servidor (\`${chatLideresChannelId}\`). Contate o administrador.`);
    }

    const requestId = crypto.randomUUID();

    // Registra a solicitação no banco
    await banRepo.createBanRequest({
      id: requestId,
      targetUserId: targetUser.id,
      targetUserTag: targetUser.tag || targetUser.username,
      requestedById: interaction.user.id,
      requestedByTag: interaction.user.tag || interaction.user.username,
      reason: motivo,
      evidence: evidencias,
      status: 'pending',
      channelId: chLideres.id
    });

    const banEmbed = new EmbedBuilder()
      .setTitle('⚖️ SOLICITAÇÃO DE BANIMENTO & EXPURGO DA COALIZÃO')
      .setDescription(
        `Uma nova solicitação de banimento foi aberta para deliberação das Lideranças e Staff da Coalizão Vampir.\n` +
        `Para efetivação da punição máxima, é necessária a validação da liderança.`
      )
      .addFields(
        { name: '👤 Alvo / Infrator', value: `<@${targetUser.id}> (\`${targetUser.tag || targetUser.username}\` | \`${targetUser.id}\`)`, inline: false },
        { name: '🛡️ Solicitado por', value: `<@${interaction.user.id}> (\`${interaction.user.tag || interaction.user.username}\`)`, inline: true },
        { name: '⏳ Status', value: '`🟡 AGUARDANDO DELIBERAÇÃO`', inline: true },
        { name: '📝 Motivo Declarado', value: `\`\`\`${motivo}\`\`\``, inline: false }
      )
      .setColor(Colors.DarkRed)
      .setThumbnail(targetUser.displayAvatarURL({ dynamic: true }) || null)
      .setFooter({ text: `ID: ${requestId} • Decisão Soberana da Liderança` })
      .setTimestamp();

    if (evidencias && evidencias.trim().length > 0) {
      banEmbed.addFields({
        name: '🔗 Evidências / Observações',
        value: evidencias.length > 1000 ? evidencias.slice(0, 997) + '...' : evidencias,
        inline: false
      });
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`btn_confirm_ban_${requestId}`)
        .setLabel('Confirmar Banimento')
        .setEmoji('🔨')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`btn_cancel_ban_${requestId}`)
        .setLabel('Recusar / Cancelar')
        .setEmoji('❌')
        .setStyle(ButtonStyle.Secondary)
    );

    const sentMessage = await chLideres.send({
      content: `📢 **CONVOCAÇÃO DE LIDERANÇAS:** Deliberação de banimento solicitada por <@${interaction.user.id}>.`,
      embeds: [banEmbed],
      components: [row]
    });

    await banRepo.updateBanRequest(requestId, {
      messageId: sentMessage.id
    });

    return interaction.editReply({
      content: `✅ Solicitação de banimento contra <@${targetUser.id}> enviada com sucesso para o canal de lideranças (<#${chLideres.id}>).`
    });
  }

  // --- /limpar-validados ---
  if (commandName === 'limpar-validados') {
    await interaction.deferReply({ ephemeral: true });

    const isStaff = isStaffMember(interaction.member, guild, config);

    if (!isStaff) {
      return interaction.editReply('❌ Permissão negada. Apenas Administradores e Staff Geral podem executar a limpeza de validados.');
    }

    await guild.members.fetch().catch(() => {});
    const validadoRoleId = config?.roles?.validado;
    const staffRoleId = config?.roles?.staff;
    const callerRoleId = config?.roles?.caller;
    const liderRoleId = config?.roles?.lider;
    const oficialRoleId = config?.roles?.oficial;

    if (!validadoRoleId) {
      return interaction.editReply('❌ Cargo de Player Validado não está configurado no sistema.');
    }

    const allGuilds = getGuilds();
    const activeGuildRoleIds = new Set(allGuilds.map(g => g.roleId).filter(Boolean));
    const allLeaderIds = new Set(allGuilds.map(g => g.leaderId).filter(Boolean));
    const allOfficerIds = new Set();
    const allCallerIds = new Set();
    allGuilds.forEach(g => {
      (g.officerIds || []).forEach(id => allOfficerIds.add(id));
      (g.callerIds || []).forEach(id => allCallerIds.add(id));
    });

    let cleanedCount = 0;
    const cleanedUsers = [];

    for (const [, m] of guild.members.cache) {
      if (m.user.bot) continue;
      if (isMasterAdmin(m.id, null, guild)) continue;
      if (staffRoleId && m.roles.cache.has(staffRoleId)) continue;

      const hasActiveGuild = [...m.roles.cache.keys()].some(rId => activeGuildRoleIds.has(rId));
      if (!hasActiveGuild) {
        let modified = false;

        if (m.roles.cache.has(validadoRoleId)) {
          await m.roles.remove(validadoRoleId).catch(() => {});
          modified = true;
        }

        if (callerRoleId && m.roles.cache.has(callerRoleId) && !allCallerIds.has(m.id)) {
          await m.roles.remove(callerRoleId).catch(() => {});
          modified = true;
        }

        if (oficialRoleId && m.roles.cache.has(oficialRoleId) && !allOfficerIds.has(m.id)) {
          await m.roles.remove(oficialRoleId).catch(() => {});
          modified = true;
        }
        if (config?.roles?.oficialScarlet2 && m.roles.cache.has(config.roles.oficialScarlet2) && !allOfficerIds.has(m.id)) {
          await m.roles.remove(config.roles.oficialScarlet2).catch(() => {});
          modified = true;
        }
        if (config?.roles?.oficialRust2 && m.roles.cache.has(config.roles.oficialRust2) && !allOfficerIds.has(m.id)) {
          await m.roles.remove(config.roles.oficialRust2).catch(() => {});
          modified = true;
        }

        if (liderRoleId && m.roles.cache.has(liderRoleId) && !allLeaderIds.has(m.id)) {
          await m.roles.remove(liderRoleId).catch(() => {});
          modified = true;
        }
        if (config?.roles?.liderScarlet2 && m.roles.cache.has(config.roles.liderScarlet2) && !allLeaderIds.has(m.id)) {
          await m.roles.remove(config.roles.liderScarlet2).catch(() => {});
          modified = true;
        }
        if (config?.roles?.liderRust2 && m.roles.cache.has(config.roles.liderRust2) && !allLeaderIds.has(m.id)) {
          await m.roles.remove(config.roles.liderRust2).catch(() => {});
          modified = true;
        }

        if (modified) {
          cleanedCount++;
          cleanedUsers.push(`<@${m.id}> (\`${m.user.tag || m.user.username}\`)`);
        }
      }
    }

    const embed = new EmbedBuilder()
      .setTitle('🧹 Varredura de Players Validados Concluída')
      .setColor(cleanedCount > 0 ? Colors.Green : Colors.Blue)
      .setDescription(
        cleanedCount > 0
          ? `Foram encontrados e regularizados **${cleanedCount} membro(s)** que estavam com cargo de aliança sem pertencer a nenhuma guild ativa:\n\n${cleanedUsers.slice(0, 20).join('\n')}${cleanedUsers.length > 20 ? `\n*...e mais ${cleanedUsers.length - 20} membros.*` : ''}`
          : '✅ Todos os membros com cargo `Player Validado` pertencem a uma guild ativa ou à Staff! Nenhum membro órfão encontrado.'
      )
      .setFooter({ text: 'Varredura de consistência Zero-Trust' })
      .setTimestamp();

    return interaction.editReply({ embeds: [embed] });
  }

  return false;
}

module.exports = { handlePanelAndVoiceCommand };
