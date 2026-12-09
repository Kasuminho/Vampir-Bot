const {
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  Colors,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');

const {
  getServerConfig,
  getGuilds,
  findGuildById,
  findApplicationById,
  updateApplicationStatus
} = require('../data_manager');
const { updateSingleGuildCard } = require('../recruitment_panel');
const { renderOrUpdateGuildPanel } = require('../guild_panel');
const { renderOrUpdateBossPanel } = require('../boss_manager');
const { renderOrUpdateVoicePanel } = require('../voice_panel');
const {
  renderOrUpdatePresencePanel,
  handleValidationDecision,
  getUserAttendanceSummary,
  getMemberGuild
} = require('../attendance_manager');
const { createAuthResponse } = require('../services/overlayService');
const banRepo = require('../database/ban_repo');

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
 * Roteia e trata todas as interações de botão (interaction.isButton())
 */
async function handleButton(interaction, refreshServerStats) {
  const config = getServerConfig();
  const guild = interaction.guild;
  const { customId } = interaction;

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

  // --- ABRIR MODAL DE TRANSFERÊNCIA DE GUILD (btn_open_transfer_modal) ---
  if (customId === 'btn_open_transfer_modal') {
    const modal = new ModalBuilder()
      .setCustomId('modal_guild_transfer')
      .setTitle('Transferência de Guild');

    const inputNick = new TextInputBuilder()
      .setCustomId('nick_classe')
      .setLabel('Seu Nick in-game e Classe/Nível:')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: BloodLord - Bloodstained Lv 65')
      .setRequired(true)
      .setMaxLength(60);

    const inputGuildAtual = new TextInputBuilder()
      .setCustomId('guild_atual')
      .setLabel('Sua Guilda Atual:')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: No Mercy [NOM]')
      .setRequired(true)
      .setMaxLength(50);

    const inputGuildDestino = new TextInputBuilder()
      .setCustomId('guild_destino')
      .setLabel('Guilda Pretendida (Destino):')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: AlcatraZ [ALC]')
      .setRequired(true)
      .setMaxLength(50);

    const inputMotivo = new TextInputBuilder()
      .setCustomId('motivo')
      .setLabel('Motivo / Já alinhou com o Líder atual?')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Ex: Amigos jogando na ALC. Já conversei com o oficial da NOM e está alinhado.')
      .setRequired(true)
      .setMaxLength(500);

    modal.addComponents(
      new ActionRowBuilder().addComponents(inputNick),
      new ActionRowBuilder().addComponents(inputGuildAtual),
      new ActionRowBuilder().addComponents(inputGuildDestino),
      new ActionRowBuilder().addComponents(inputMotivo)
    );

    return interaction.showModal(modal);
  }

  // --- ABRIR MODAL DE APLICAÇÃO (apply_guild_...) ---
  if (customId.startsWith('apply_guild_')) {
    const targetGuildId = customId.replace('apply_guild_', '');
    const targetGuild = findGuildById(targetGuildId);

    if (!targetGuild) {
      if (interaction.message && interaction.message.deletable) {
        await interaction.message.delete().catch(() => {});
      }
      return interaction.reply({
        content: '⚠️ Este card de guilda estava desatualizado e foi removido. Por favor, clique no card oficial atualizado logo abaixo!',
        ephemeral: true
      });
    }

    // Checar se já possui cargo de alguma guild da Coalizão
    const member = interaction.member;
    const allGuilds = getGuilds();
    const existingGuild = allGuilds.find(g => member.roles.cache.has(g.roleId));

    if (existingGuild) {
      if (existingGuild.id === targetGuild.id) {
        return interaction.reply({
          content: `⚠️ Você já faz parte da guild **[${targetGuild.tag}] ${targetGuild.name}**! / You are already a member of **[${targetGuild.tag}] ${targetGuild.name}**!`,
          ephemeral: true
        });
      }

      // Já possui tag de outra guild: BLOQUEIA E INDICA O FLUXO DE TRANSFERÊNCIA
      const rowTransfer = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('btn_open_transfer_modal')
          .setLabel('🔄 Transferir / Transfer Guild')
          .setStyle(ButtonStyle.Primary)
      );

      return interaction.reply({
        content:
          `⛔ **Inscrição Não Permitida / Application Blocked!**\n\n` +
          `🇧🇷 Você já é membro da guild **[${existingGuild.tag}] ${existingGuild.name}**. Para trocar de guilda na Coalizão, use o fluxo de **Transferência de Guild**.\n` +
          `🇺🇸 You are already a member of **[${existingGuild.tag}] ${existingGuild.name}**. To switch guilds within the Coalition, please use the **Guild Transfer** flow below:`,
        components: [rowTransfer],
        ephemeral: true
      });
    }

    // Criação do Modal de Aplicação (Bilíngue PT / EN)
    const modal = new ModalBuilder()
      .setCustomId(`modal_apply_${targetGuild.id}`)
      .setTitle(`Apply / Ficha: [${targetGuild.tag}] ${targetGuild.name}`.slice(0, 45));

    const inputNick = new TextInputBuilder()
      .setCustomId('nick')
      .setLabel('Nick in-game / In-game Nick (Vampir):')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: VampirSlayer')
      .setRequired(true)
      .setMaxLength(50);

    const inputClasse = new TextInputBuilder()
      .setCustomId('classe')
      .setLabel('Classe / Class & Build:')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: Bloodstained / Melee Sustain')
      .setRequired(true)
      .setMaxLength(60);

    const inputHorario = new TextInputBuilder()
      .setCustomId('horarios')
      .setLabel('Level & Horários / Level & Playtimes:')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Ex: Lv 45, online 19:00 - 23:00 BRT / UTC-3')
      .setRequired(true)
      .setMaxLength(300);

    const inputSobre = new TextInputBuilder()
      .setCustomId('sobre')
      .setLabel('Experiência / Experience (Optional):')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Conte sua experiência em MMOs / Tell us about your MMO experience.')
      .setRequired(false)
      .setMaxLength(500);

    modal.addComponents(
      new ActionRowBuilder().addComponents(inputNick),
      new ActionRowBuilder().addComponents(inputClasse),
      new ActionRowBuilder().addComponents(inputHorario),
      new ActionRowBuilder().addComponents(inputSobre)
    );

    return interaction.showModal(modal);
  }

  // --- APROVAÇÃO DE CANDIDATURA (approve_app_...) ---
  if (customId.startsWith('approve_app_')) {
    const appId = customId.replace('approve_app_', '');
    const app = findApplicationById(appId);

    if (!app) {
      return interaction.reply({ content: '❌ Ficha de candidatura não encontrada.', ephemeral: true });
    }

    if (app.status !== 'pending') {
      return interaction.reply({ content: `⚠️ Esta candidatura já foi finalizada como **${app.status}**.`, ephemeral: true });
    }

    const targetGuild = findGuildById(app.guildId);
    const isLeader = interaction.user.id === targetGuild?.leaderId || (targetGuild?.officerIds && targetGuild.officerIds.includes(interaction.user.id));
    const isStaff = config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff);

    if (!isLeader && !isStaff) {
      return interaction.reply({
        content: '❌ Apenas o líder desta guild, seus oficiais ou a Staff podem aprovar candidaturas.',
        ephemeral: true
      });
    }

    await interaction.deferUpdate();

    // Atualiza banco
    updateApplicationStatus(appId, 'approved', interaction.user.id);

    // Adiciona cargos ao candidato
    try {
      const candidateMember = await guild.members.fetch(app.userId);
      if (candidateMember) {
        if (targetGuild && targetGuild.roleId) {
          // Remove automaticamente qualquer outro cargo de guilda da Coalizão para evitar tag dupla
          const allGuilds = getGuilds();
          for (const g of allGuilds) {
            if (g.id !== targetGuild.id && candidateMember.roles.cache.has(g.roleId)) {
              await candidateMember.roles.remove(g.roleId, 'Remoção de guild anterior na aprovação').catch(() => {});
            }
          }
          await candidateMember.roles.add(targetGuild.roleId);
        }
        if (config && config.roles && config.roles.validado) {
          await candidateMember.roles.add(config.roles.validado);
        }

        // Notificar via DM
        try {
          await candidateMember.send({
            embeds: [
              new EmbedBuilder()
                .setTitle('🎉 APROVADO / APPLICATION APPROVED!')
                .setDescription(
                  `🇧🇷 Você foi aceito na guild **[${targetGuild?.tag}] ${targetGuild?.name}**! Seus cargos e canais em **${guild.name}** foram liberados.\n\n` +
                  `🇺🇸 You have been accepted into **[${targetGuild?.tag}] ${targetGuild?.name}**! Your roles and channels in **${guild.name}** are now unlocked.\n\n` +
                  `*Bem-vindo / Welcome!*`
                )
                .setColor(Colors.Green)
                .setTimestamp()
            ]
          });
        } catch {
          console.log(`[DM] Não foi possível enviar DM para o usuário ${app.userId}`);
        }
      }
    } catch (err) {
      console.error('[ERRO] Falha ao dar cargo ao candidato:', err);
    }

    // Edita mensagem de aprovação desativando botões
    const updatedEmbed = EmbedBuilder.from(interaction.message.embeds[0])
      .setColor(Colors.Green)
      .addFields({
        name: '📌 Decisão da Liderança',
        value: `✅ **APROVADO** por <@${interaction.user.id}> em <t:${Math.floor(Date.now() / 1000)}:f>`
      });

    await interaction.message.edit({
      embeds: [updatedEmbed],
      components: [] // remove os botões
    });

    // Log no canal de logs
    if (config?.channels?.logs) {
      try {
        const chLogs = await guild.channels.fetch(config.channels.logs);
        if (chLogs) {
          await chLogs.send({
            embeds: [
              new EmbedBuilder()
                .setTitle('✅ Candidatura Aprovada')
                .setDescription(
                  `• **Jogador:** <@${app.userId}> (\`${app.nick}\`)\n` +
                  `• **Guild:** [${targetGuild?.tag}] ${targetGuild?.name}\n` +
                  `• **Aprovado por:** <@${interaction.user.id}>`
                )
                .setColor(Colors.Green)
                .setTimestamp()
            ]
          });
        }
      } catch {}
    }

    // Atualiza o contador de membros no painel público e stats do topo
    if (typeof refreshServerStats === 'function') {
      refreshServerStats(interaction.client).catch(() => {});
    }
    if (config?.channels?.recrutamento && targetGuild) {
      guild.channels.fetch(config.channels.recrutamento)
        .then(chRec => { if (chRec) updateSingleGuildCard(guild, chRec, targetGuild); })
        .catch(() => {});
    }
  }

  // --- RECUSA DE CANDIDATURA (reject_app_...) ---
  if (customId.startsWith('reject_app_')) {
    const appId = customId.replace('reject_app_', '');
    const app = findApplicationById(appId);

    if (!app) {
      return interaction.reply({ content: '❌ Ficha de candidatura não encontrada.', ephemeral: true });
    }

    if (app.status !== 'pending') {
      return interaction.reply({ content: `⚠️ Esta candidatura já foi finalizada como **${app.status}**.`, ephemeral: true });
    }

    const targetGuild = findGuildById(app.guildId);
    const isLeader = interaction.user.id === targetGuild?.leaderId || (targetGuild?.officerIds && targetGuild.officerIds.includes(interaction.user.id));
    const isStaff = config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff);

    if (!isLeader && !isStaff) {
      return interaction.reply({
        content: '❌ Apenas o líder desta guild, seus oficiais ou a Staff podem recusar candidaturas.',
        ephemeral: true
      });
    }

    await interaction.deferUpdate();

    updateApplicationStatus(appId, 'rejected', interaction.user.id);

    // Notificar via DM com respeito
    try {
      const candidateUser = await interaction.client.users.fetch(app.userId);
      if (candidateUser) {
        await candidateUser.send({
          embeds: [
            new EmbedBuilder()
              .setTitle('Candidatura Não Aprovada / Application Declined')
              .setDescription(
                `🇧🇷 Sua candidatura para **[${targetGuild?.tag}] ${targetGuild?.name}** não foi aceita no momento. Você pode aplicar para outra guilda no canal de recrutamento.\n\n` +
                `🇺🇸 Your application to **[${targetGuild?.tag}] ${targetGuild?.name}** was not accepted at this time. Feel free to apply to another guild in the recruitment channel.`
              )
              .setColor(Colors.Red)
              .setTimestamp()
          ]
        });
      }
    } catch {}

    // Atualiza o embed
    const updatedEmbed = EmbedBuilder.from(interaction.message.embeds[0])
      .setColor(Colors.Red)
      .addFields({
        name: '📌 Decisão da Liderança',
        value: `❌ **RECUSADO** por <@${interaction.user.id}> em <t:${Math.floor(Date.now() / 1000)}:f>`
      });

    await interaction.message.edit({
      embeds: [updatedEmbed],
      components: []
    });

    // Log
    if (config?.channels?.logs) {
      try {
        const chLogs = await guild.channels.fetch(config.channels.logs);
        if (chLogs) {
          await chLogs.send({
            embeds: [
              new EmbedBuilder()
                .setTitle('❌ Candidatura Recusada')
                .setDescription(
                  `• **Jogador:** <@${app.userId}> (\`${app.nick}\`)\n` +
                  `• **Guild:** [${targetGuild?.tag}] ${targetGuild?.name}\n` +
                  `• **Recusado por:** <@${interaction.user.id}>`
                )
                .setColor(Colors.Red)
                .setTimestamp()
            ]
          });
        }
      } catch {}
    }
    return;
  }

  // --- APROVAÇÃO DE TRANSFERÊNCIA (approve_trans_...) ---
  if (customId.startsWith('approve_trans_')) {
    const appId = customId.replace('approve_trans_', '');
    const app = findApplicationById(appId);

    if (!app) {
      return interaction.reply({ content: '❌ Ficha de transferência não encontrada.', ephemeral: true });
    }

    if (app.status !== 'pending') {
      return interaction.reply({ content: `⚠️ Esta transferência já foi finalizada como **${app.status}**.`, ephemeral: true });
    }

    const allGuilds = getGuilds();
    const targetGuild = findGuildById(app.guildId);
    const oldGuild = app.oldGuildId ? findGuildById(app.oldGuildId) : null;

    const isLeader = interaction.user.id === targetGuild?.leaderId || (targetGuild?.officerIds && targetGuild.officerIds.includes(interaction.user.id));
    const isStaff = config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff);

    if (!isLeader && !isStaff) {
      return interaction.reply({
        content: `❌ Apenas o Líder ou Oficiais de **[${targetGuild?.tag}]** (ou Staff) podem aprovar esta transferência.`,
        ephemeral: true
      });
    }

    await interaction.deferUpdate();

    // 1. Atualizar banco de dados
    updateApplicationStatus(appId, 'approved', interaction.user.id);

    // 2. Troca de Cargos: REMOVE DA GUILDA ANTERIOR E ADICIONA NA NOVA
    try {
      const candidateMember = await guild.members.fetch(app.userId).catch(() => null);
      if (candidateMember) {
        // Remove cargos de qualquer guilda anterior
        for (const g of allGuilds) {
          if (g.id !== targetGuild?.id && g.roleId && candidateMember.roles.cache.has(g.roleId)) {
            await candidateMember.roles.remove(g.roleId).catch(() => {});
          }
        }

        // Adiciona cargo da nova guild
        if (targetGuild && targetGuild.roleId) {
          await candidateMember.roles.add(targetGuild.roleId).catch(() => {});
        }
        if (config?.roles?.validado) {
          await candidateMember.roles.add(config.roles.validado).catch(() => {});
        }

        // Notificar via DM
        try {
          await candidateMember.send({
            embeds: [
              new EmbedBuilder()
                .setTitle('🎉 PARABÉNS! SUA TRANSFERÊNCIA FOI APROVADA!')
                .setDescription(
                  `Sua transferência para a legião **[${targetGuild?.tag}] ${targetGuild?.name}** foi aprovada!\n\n` +
                  `✅ **Cargo Anterior:** Removido do seu perfil.\n` +
                  `🏰 **Novo Cargo:** <@&${targetGuild?.roleId}> liberado!\n\n` +
                  `*Alinhe com a nova liderança a entrada in-game assim que o cooldown de 24h expirar.*`
                )
                .setColor(Colors.Green)
                .setTimestamp()
            ]
          });
        } catch {}
      }
    } catch (err) {
      console.warn('[TRANSFER] Falha ao atualizar cargos do membro:', err.message);
    }

    // Atualiza o vínculo de presenças do jogador transferido para acompanhar a nova guilda
    try {
      const { transferUserAttendance, renderOrUpdatePresencePanel } = require('../attendance_manager');
      await transferUserAttendance(candidateMember.id, targetGuild);
      if (config?.channels?.painelPresencas) {
        guild.channels.fetch(config.channels.painelPresencas).then(ch => {
          if (ch) renderOrUpdatePresencePanel(guild, ch);
        }).catch(() => {});
      }
    } catch (err) {
      console.warn('[TRANSFER] Aviso ao transferir presenças:', err.message);
    }

    // 3. Atualiza a mensagem no canal de aprovações
    const currentEmbed = interaction.message.embeds[0];
    const updatedEmbed = EmbedBuilder.from(currentEmbed)
      .setColor(Colors.Green)
      .addFields({
        name: '📌 Decisão da Liderança',
        value: `✅ **TRANSFERÊNCIA APROVADA** por <@${interaction.user.id}> em <t:${Math.floor(Date.now() / 1000)}:f>\n*(Cargo da guilda anterior removido e novo cargo entregue com sucesso)*`
      });

    await interaction.message.edit({
      embeds: [updatedEmbed],
      components: []
    });

    // 4. Anunciar no canal de transferências
    const chTransferenciaId = config?.channels?.transferencia;
    try {
      const chTransferencia = chTransferenciaId ? await guild.channels.fetch(chTransferenciaId).catch(() => null) : null;
      if (chTransferencia) {
        await chTransferencia.send({
          embeds: [
            new EmbedBuilder()
              .setTitle('✅ Transferência de Guild Concluída!')
              .setDescription(
                `• **Jogador:** <@${app.userId}> (\`${app.nick}\`)\n` +
                `• **Origem:** ${oldGuild ? `[${oldGuild.tag}] ${oldGuild.name}` : '*Sem guilda anterior*'}\n` +
                `• **Novo Clã:** **[${targetGuild?.tag}] ${targetGuild?.name}**\n` +
                `• **Aprovado por:** <@${interaction.user.id}>`
              )
              .setColor(Colors.Green)
              .setTimestamp()
          ]
        }).catch(() => {});
      }
    } catch {}

    // 5. Log
    if (config?.channels?.logs) {
      try {
        const chLogs = await guild.channels.fetch(config.channels.logs);
        if (chLogs) {
          await chLogs.send({
            embeds: [
              new EmbedBuilder()
                .setTitle('🔄 Transferência Concluída')
                .setDescription(
                  `• **Jogador:** <@${app.userId}>\n` +
                  `• **De:** [${oldGuild?.tag || '?'}] ${oldGuild?.name || '?'}\n` +
                  `• **Para:** [${targetGuild?.tag}] ${targetGuild?.name}\n` +
                  `• **Aprovado por:** <@${interaction.user.id}>`
                )
                .setColor(Colors.Green)
                .setTimestamp()
            ]
          });
        }
      } catch {}
    }

    if (refreshServerStats) refreshServerStats(guild);
    return;
  }

  // --- RECUSA DE TRANSFERÊNCIA (reject_trans_...) ---
  if (customId.startsWith('reject_trans_')) {
    const appId = customId.replace('reject_trans_', '');
    const app = findApplicationById(appId);

    if (!app) {
      return interaction.reply({ content: '❌ Ficha de transferência não encontrada.', ephemeral: true });
    }

    if (app.status !== 'pending') {
      return interaction.reply({ content: `⚠️ Esta transferência já foi finalizada como **${app.status}**.`, ephemeral: true });
    }

    const targetGuild = findGuildById(app.guildId);
    const isLeader = interaction.user.id === targetGuild?.leaderId || (targetGuild?.officerIds && targetGuild.officerIds.includes(interaction.user.id));
    const isStaff = config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff);

    if (!isLeader && !isStaff) {
      return interaction.reply({
        content: `❌ Apenas o Líder ou Oficiais de **[${targetGuild?.tag}]** (ou Staff) podem recusar esta transferência.`,
        ephemeral: true
      });
    }

    await interaction.deferUpdate();

    updateApplicationStatus(appId, 'rejected', interaction.user.id);

    const currentEmbed = interaction.message.embeds[0];
    const updatedEmbed = EmbedBuilder.from(currentEmbed)
      .setColor(Colors.Red)
      .addFields({
        name: '📌 Decisão da Liderança',
        value: `❌ **TRANSFERÊNCIA RECUSADA** por <@${interaction.user.id}> em <t:${Math.floor(Date.now() / 1000)}:f>`
      });

    await interaction.message.edit({
      embeds: [updatedEmbed],
      components: []
    });

    // Notificar via DM
    try {
      const candidateMember = await guild.members.fetch(app.userId).catch(() => null);
      if (candidateMember) {
        await candidateMember.send({
          embeds: [
            new EmbedBuilder()
              .setTitle('❌ SOLICITAÇÃO DE TRANSFERÊNCIA RECUSADA')
              .setDescription(
                `Sua solicitação de transferência para **[${targetGuild?.tag}] ${targetGuild?.name}** não foi aceita no momento.\n` +
                `Você permanece com seus acessos e cargo na sua guilda atual normalmente.`
              )
              .setColor(Colors.Red)
              .setTimestamp()
          ]
        });
      }
    } catch {}

    return;
  }

  // --- CONFIRMAR BANIMENTO ---
  if (customId.startsWith('btn_confirm_ban_')) {
    const requestId = customId.replace('btn_confirm_ban_', '');
    const banReq = await banRepo.findBanRequestById(requestId);

    if (!banReq) {
      return interaction.reply({
        content: '❌ Solicitação de banimento não encontrada no sistema.',
        ephemeral: true
      });
    }

    if (banReq.status !== 'pending') {
      return interaction.reply({
        content: `⚠️ Esta solicitação já foi finalizada com o status **${banReq.status.toUpperCase()}**.`,
        ephemeral: true
      });
    }

    const isMasterAdmin = interaction.user.id === '273600843251712020' ||
      interaction.user.id === guild.ownerId ||
      interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    const isStaff = isMasterAdmin || (config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff));
    const isLider = (config?.roles?.lider && interaction.member.roles.cache.has(config.roles.lider)) ||
      (config?.roles?.liderScarlet2 && interaction.member.roles.cache.has(config.roles.liderScarlet2)) ||
      (config?.roles?.liderRust2 && interaction.member.roles.cache.has(config.roles.liderRust2));
    const isOficial = (config?.roles?.oficial && interaction.member.roles.cache.has(config.roles.oficial)) ||
      (config?.roles?.oficialScarlet2 && interaction.member.roles.cache.has(config.roles.oficialScarlet2)) ||
      (config?.roles?.oficialRust2 && interaction.member.roles.cache.has(config.roles.oficialRust2));

    if (!isStaff && !isLider && !isOficial) {
      return interaction.reply({
        content: '❌ Permissão negada. Apenas Líderes, Oficiais e Staff podem confirmar banimentos.',
        ephemeral: true
      });
    }

    // Regra de segurança: O solicitante não pode confirmar o próprio ban, EXCETO se for o MasterAdmin / Kas
    if (!isMasterAdmin && interaction.user.id === banReq.requested_by_id) {
      return interaction.reply({
        content: '⚠️ Você não pode confirmar um banimento solicitado por você mesmo. É necessária a confirmação de outro Líder ou Staff.',
        ephemeral: true
      });
    }

    await interaction.deferUpdate();

    // 1. Tentar notificar o usuário via DM ANTES de banir do servidor
    try {
      const targetUser = await interaction.client.users.fetch(banReq.target_user_id).catch(() => null);
      if (targetUser) {
        const dmEmbed = new EmbedBuilder()
          .setTitle('⚖️ COMUNICADO OFICIAL: BANIMENTO & EXPURGO DA COALIZÃO')
          .setDescription(
            `Você foi **banido permanentemente** do Discord oficial e de todas as atividades da Coalizão Vampir.\n\n` +
            `**Motivo:** ${banReq.reason}\n\n` +
            `Por decisão da Staff e do Conselho de Líderes, seu acesso a qualquer guilda parceira está revogado e você passa a constar como **Inimigo / KOS (Kill on Sight)** da Coalizão.`
          )
          .setColor(Colors.DarkRed)
          .setFooter({ text: 'Decisão irrevogável da Liderança da Coalizão' })
          .setTimestamp();

        await targetUser.send({ embeds: [dmEmbed] }).catch(() => {});
      }
    } catch (err) {
      console.warn(`[BAN] Não foi possível enviar DM para ${banReq.target_user_id}:`, err.message);
    }

    // 2. Executar o Ban no Discord
    let banSuccess = false;
    let banErrorMessage = null;
    try {
      await guild.members.ban(banReq.target_user_id, {
        reason: `[COALIZÃO VAMPIR] Aprovado por ${interaction.user.tag}: ${banReq.reason}`
      });
      banSuccess = true;
    } catch (err) {
      banErrorMessage = err.message;
      console.error(`[BAN] Erro ao banir usuário ${banReq.target_user_id}:`, err);
    }

    if (!banSuccess) {
      return interaction.followUp({
        content: `❌ Falha ao banir o membro no Discord: \`${banErrorMessage}\`. Verifique a hierarquia do cargo do Bot no Discord.`,
        ephemeral: true
      });
    }

    // 3. Atualizar registro no banco
    await banRepo.updateBanRequest(requestId, {
      status: 'approved',
      confirmedById: interaction.user.id,
      confirmedByTag: interaction.user.tag || interaction.user.username
    });

    // 4. Atualizar o Card no chat de líderes (desativa botões e altera status)
    try {
      const currentEmbed = interaction.message.embeds[0];
      const updatedEmbed = EmbedBuilder.from(currentEmbed).setColor(Colors.DarkRed);

      const statusIdx = currentEmbed.fields.findIndex(f => f.name.includes('Status'));
      const statusField = {
        name: '🔨 Status do Banimento',
        value: `🔴 **BANIDO & EXPULSO DA COALIZÃO**\nConfirmado e executado por <@${interaction.user.id}> em <t:${Math.floor(Date.now() / 1000)}:f>`,
        inline: false
      };

      if (statusIdx !== -1) {
        updatedEmbed.spliceFields(statusIdx, 1, statusField);
      } else {
        updatedEmbed.addFields(statusField);
      }

      await interaction.message.edit({
        embeds: [updatedEmbed],
        components: []
      });
    } catch (err) {
      console.error('[BAN] Erro ao editar card de líderes:', err);
    }

    // 5. Postar Anúncio Oficial no canal de anúncios (#anúncios)
    try {
      const anunciosChannelId = config?.channels?.anuncios;
      const chAnuncios = anunciosChannelId ? await guild.channels.fetch(anunciosChannelId).catch(() => null) : null;
      if (chAnuncios) {
        const publicEmbed = new EmbedBuilder()
          .setTitle('⚖️ COMUNICADO OFICIAL — EXPURGO & BANIMENTO DA COALIZÃO')
          .setDescription(
            `Informamos a todos os membros e guildas parceiras que o jogador <@${banReq.target_user_id}> (\`${banReq.target_user_tag || banReq.target_user_id}\`) foi **banido permanentemente** do Discord e expulso de todas as frentes da Coalizão Blackout.\n\n` +
            `**Motivo:** ${banReq.reason}\n\n` +
            `⚠️ **DIRETRIZ GERAL PARA TODAS AS GUILDAS:**\n` +
            `Este indivíduo está **terminantemente proibido** de ingressar em qualquer guilda integrante da Coalizão. Caso seja avistado no jogo em áreas neutras, de disputa ou Geena, é considerado **Inimigo / KOS (Kill on Sight)** irrevogável.`
          )
          .setColor(Colors.DarkRed)
          .setFooter({ text: 'Decisão oficial do Conselho de Líderes & Staff' })
          .setTimestamp();

        await chAnuncios.send({
          content: `🚨 **EXPURGO DA COALIZÃO:** <@${banReq.target_user_id}> foi banido permanentemente.`,
          embeds: [publicEmbed]
        });
      }
    } catch (err) {
      console.error('[BAN] Erro ao enviar anúncio de ban:', err);
    }

    // 6. Log no canal de logs
    try {
      const logsChannelId = config?.channels?.logs;
      const chLogs = logsChannelId ? await guild.channels.fetch(logsChannelId).catch(() => null) : null;
      if (chLogs) {
        const logEmbed = new EmbedBuilder()
          .setTitle('🔨 [LOG] Banimento Executado')
          .setColor(Colors.Red)
          .addFields(
            { name: 'Alvo', value: `<@${banReq.target_user_id}> (\`${banReq.target_user_id}\`)`, inline: true },
            { name: 'Solicitante', value: `<@${banReq.requested_by_id}>`, inline: true },
            { name: 'Aprovado por', value: `<@${interaction.user.id}>`, inline: true },
            { name: 'Motivo', value: banReq.reason, inline: false }
          )
          .setTimestamp();

        await chLogs.send({ embeds: [logEmbed] });
      }
    } catch (err) {}

    return;
  }

  // --- CANCELAR / RECUSAR BANIMENTO ---
  if (customId.startsWith('btn_cancel_ban_')) {
    const requestId = customId.replace('btn_cancel_ban_', '');
    const banReq = await banRepo.findBanRequestById(requestId);

    if (!banReq) {
      return interaction.reply({
        content: '❌ Solicitação de banimento não encontrada.',
        ephemeral: true
      });
    }

    if (banReq.status !== 'pending') {
      return interaction.reply({
        content: `⚠️ Esta solicitação já foi finalizada com o status **${banReq.status.toUpperCase()}**.`,
        ephemeral: true
      });
    }

    const isMasterAdmin = interaction.user.id === '273600843251712020' ||
      interaction.user.id === guild.ownerId ||
      interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    const isStaff = isMasterAdmin || (config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff));
    const isLider = (config?.roles?.lider && interaction.member.roles.cache.has(config.roles.lider)) ||
      (config?.roles?.liderScarlet2 && interaction.member.roles.cache.has(config.roles.liderScarlet2)) ||
      (config?.roles?.liderRust2 && interaction.member.roles.cache.has(config.roles.liderRust2));
    const isRequester = interaction.user.id === banReq.requested_by_id;

    if (!isRequester && !isStaff && !isLider) {
      return interaction.reply({
        content: '❌ Apenas quem solicitou, a Staff ou os Líderes podem cancelar esta solicitação.',
        ephemeral: true
      });
    }

    await interaction.deferUpdate();

    await banRepo.updateBanRequest(requestId, {
      status: 'cancelled',
      confirmedById: interaction.user.id,
      confirmedByTag: interaction.user.tag || interaction.user.username
    });

    try {
      const currentEmbed = interaction.message.embeds[0];
      const updatedEmbed = EmbedBuilder.from(currentEmbed).setColor(Colors.Grey);

      const statusIdx = currentEmbed.fields.findIndex(f => f.name.includes('Status'));
      const statusField = {
        name: '❌ Status',
        value: `⚪ **SOLICITAÇÃO RECUSADA / CANCELADA** por <@${interaction.user.id}> em <t:${Math.floor(Date.now() / 1000)}:f>`,
        inline: false
      };

      if (statusIdx !== -1) {
        updatedEmbed.spliceFields(statusIdx, 1, statusField);
      } else {
        updatedEmbed.addFields(statusField);
      }

      await interaction.message.edit({
        embeds: [updatedEmbed],
        components: []
      });
    } catch (err) {
      console.error('[BAN] Erro ao cancelar card de ban:', err);
    }

    return;
  }

  // =========================================================================
  // --- PAINEL DE GESTÃO DA GUILDA (btn_gp_*) ---
  // =========================================================================
  if (customId.startsWith('btn_gp_')) {
    const isMasterAdmin = interaction.user.id === '273600843251712020' ||
      interaction.user.id === guild.ownerId ||
      interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    const isStaff = isMasterAdmin || (config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff));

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
}

module.exports = {
  handleButton
};
