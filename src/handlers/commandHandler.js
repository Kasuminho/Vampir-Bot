const { Colors, EmbedBuilder, ChannelType, PermissionFlagsBits, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const crypto = require('crypto');
const banRepo = require('../database/ban_repo');
const {
  getServerConfig,
  getGuilds,
  addGuild,
  findGuildById,
  findGuildsByLeaderId,
  addGuildOfficer,
  removeGuildOfficer,
  setGuildLeader,
  updateGuild,
  removeGuild,
  addGuildCaller,
  removeGuildCaller,
  findGuildsByCallerId
} = require('../data_manager');
const { renderRecruitmentPanel, updateSingleGuildCard } = require('../recruitment_panel');
const { renderOrUpdateGuildPanel, renderAllGuildPanels } = require('../guild_panel');
const { renderOrUpdateTransferPanel } = require('../transfer_panel');
const { syncRoleHierarchy } = require('../services/roleHierarchyService');
const {
  getBossData,
  saveBossData,
  parseTimeInput,
  renderOrUpdateBossPanel,
  getFixedScheduleStatus
} = require('../boss_manager');
const {
  recordAttendance,
  getUserDkp,
  getDkpRanking
} = require('../dkp_manager');
const {
  submitAttendance,
  renderOrUpdatePresencePanel,
  getUserAttendanceSummary,
  extendGeenaWindow,
  renderOrUpdateCheckinBanner
} = require('../attendance_manager');
const { createAuthResponse, renderOverlayPanel, executeCommandCall, evaluateMemberPermissions, broadcastGuildsUpdate } = require('../services/overlayService');
const { activateLockdown, deactivateLockdown, getLockdownStatus, getNextGeenaEvent } = require('../services/lockdownService');

function parseHexColor(input) {
  if (!input) return '#9B59B6';
  let str = input.trim();
  if (str.startsWith('#')) str = str.slice(1);
  if (/^[0-9A-Fa-f]{6}$/.test(str)) {
    return '#' + str.toUpperCase();
  }
  return '#9B59B6';
}

function isScarlet2Server(serverName) {
  const s = (serverName || '').toLowerCase();
  return s.includes('scarlet') || s.includes('1');
}

function memberHasLeaderRole(member, config) {
  if (!member || !config?.roles) return false;
  return (config.roles.lider && member.roles.cache.has(config.roles.lider)) ||
         (config.roles.liderScarlet2 && member.roles.cache.has(config.roles.liderScarlet2)) ||
         (config.roles.liderRust2 && member.roles.cache.has(config.roles.liderRust2));
}

function memberHasOfficerRole(member, config) {
  if (!member || !config?.roles) return false;
  return (config.roles.oficial && member.roles.cache.has(config.roles.oficial)) ||
         (config.roles.oficialScarlet2 && member.roles.cache.has(config.roles.oficialScarlet2)) ||
         (config.roles.oficialRust2 && member.roles.cache.has(config.roles.oficialRust2));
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

async function handleCommand(interaction, refreshServerStats) {
  const config = getServerConfig();
  const guild = interaction.guild;
  const member = interaction.member;
  const { commandName } = interaction;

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

  // --- /editar-guild ---
  if (commandName === 'editar-guild') {
    await interaction.deferReply({ ephemeral: true });

    const tagInput = interaction.options.getString('tag');
    const novaTagInput = interaction.options.getString('nova_tag');
    const corInput = interaction.options.getString('cor');
    const descricaoInput = interaction.options.getString('descricao');
    const iconeUrlInput = interaction.options.getString('icone_url');

    if (!novaTagInput && !corInput && !descricaoInput && !iconeUrlInput) {
      return interaction.editReply('⚠️ Você precisa informar ao menos uma opção para alterar: `nova_tag`, `cor`, `descricao` ou `icone_url`.');
    }

    const allGuilds = getGuilds();
    let targetGuild = null;

    if (tagInput) {
      targetGuild = allGuilds.find(g => g.tag.toUpperCase() === tagInput.toUpperCase().trim());
      if (!targetGuild) {
        return interaction.editReply(`❌ Nenhuma guild encontrada com a tag **[${tagInput.toUpperCase()}]**.`);
      }
    } else {
      const userGuilds = findGuildsByLeaderId(interaction.user.id);
      if (userGuilds.length === 0) {
        return interaction.editReply('❌ Você não é líder ou oficial de nenhuma guild registrada. Se você for da Staff Geral, forneça a opção `tag` para especificar a guild.');
      }
      if (userGuilds.length > 1) {
        const tagsList = userGuilds.map(g => `\`${g.tag}\``).join(', ');
        return interaction.editReply(`⚠️ Você faz parte da liderança de mais de uma guild (${tagsList}). Por favor, especifique o parâmetro \`tag\` da guild desejada.`);
      }
      targetGuild = userGuilds[0];
    }

    const isMasterAdmin = interaction.user.id === '273600843251712020' ||
      interaction.user.id === guild.ownerId ||
      interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    const isMainLeader = interaction.user.id === targetGuild.leaderId;
    const isOfficer = targetGuild.officerIds && targetGuild.officerIds.includes(interaction.user.id);
    const isStaffGeneral = isMasterAdmin || (config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff));

    // Se estiver tentando alterar a TAG, exige Líder Principal ou Staff Geral
    if (novaTagInput && !isMainLeader && !isStaffGeneral) {
      return interaction.editReply(`❌ Permissão negada. Apenas o Líder Principal de **[${targetGuild.tag}]** (<@${targetGuild.leaderId}>) ou a Staff Geral pode alterar a TAG da guild.`);
    }

    // Para as demais alterações, qualquer Líder, Oficial da guild ou Staff Geral pode
    if (!isMainLeader && !isOfficer && !isStaffGeneral) {
      return interaction.editReply(`❌ Permissão negada. Você não pertence à liderança da guild **[${targetGuild.tag}] ${targetGuild.name}**.`);
    }

    const updates = {};
    const changesList = [];

    if (novaTagInput) {
      const cleanNewTag = novaTagInput.trim().toUpperCase();
      if (cleanNewTag.length < 2 || cleanNewTag.length > 6) {
        return interaction.editReply('⚠️ A nova TAG deve conter entre 2 e 6 caracteres (ex: ALC, OLP, NOM).');
      }

      const tagInUse = allGuilds.find(g => g.id !== targetGuild.id && g.tag.toUpperCase() === cleanNewTag);
      if (tagInUse) {
        return interaction.editReply(`❌ A TAG **[${cleanNewTag}]** já está em uso pela guild **${tagInUse.name}**! Escolha outra.`);
      }

      const oldTag = targetGuild.tag;
      updates.tag = cleanNewTag;
      changesList.push(`• **TAG:** Alterada de \`[${oldTag}]\` para \`[${cleanNewTag}]\``);

      // Atualiza o nome do Cargo no Discord
      try {
        const role = await guild.roles.fetch(targetGuild.roleId);
        if (role) {
          const newRoleName = `[🏰] [${cleanNewTag}] ${targetGuild.name}`;
          await role.setName(newRoleName, `Alteração de TAG solicitada por ${interaction.user.tag}`);
        }
      } catch (err) {
        console.warn('[EDITAR-GUILD] Falha ao renomear cargo:', err.message);
      }

      // Atualiza o nome da Categoria no Discord
      try {
        if (targetGuild.categoryId) {
          const cat = await guild.channels.fetch(targetGuild.categoryId);
          if (cat) {
            await cat.setName(`🏰 │ [${cleanNewTag}] ${targetGuild.name}`, `Alteração de TAG`);
          }
        }
      } catch (err) {
        console.warn('[EDITAR-GUILD] Falha ao renomear categoria:', err.message);
      }
    }

    if (corInput) {
      const newColorHex = parseHexColor(corInput);
      updates.color = newColorHex;
      changesList.push(`• **Cor:** Atualizada para \`${newColorHex}\``);

      try {
        const role = await guild.roles.fetch(targetGuild.roleId);
        if (role) await role.setColor(newColorHex, `Alteração solicitada por ${interaction.user.tag}`);
      } catch (err) {
        console.warn('[EDITAR-GUILD] Não foi possível atualizar cor do cargo:', err.message);
      }
    }

    if (descricaoInput) {
      updates.description = descricaoInput.trim();
      changesList.push(`• **Descrição:** \`${descricaoInput.trim()}\``);
    }

    if (iconeUrlInput) {
      updates.iconUrl = iconeUrlInput.trim();
      changesList.push(`• **Ícone/Brasão:** [Visualizar Imagem](${iconeUrlInput.trim()})`);
    }

    updateGuild(targetGuild.id, updates);
    if (typeof broadcastGuildsUpdate === 'function') broadcastGuildsUpdate();

    // Mescla updates no objeto targetGuild para os cards refletirem a nova TAG imediatamente
    Object.assign(targetGuild, updates);

    const replyEmbed = new EmbedBuilder()
      .setTitle(`✅ Guild [${targetGuild.tag}] ${targetGuild.name} Atualizada!`)
      .setDescription(
        `As seguintes alterações foram aplicadas com sucesso:\n\n` +
        changesList.join('\n') +
        `\n\n*O cargo, a categoria e o card no catálogo de recrutamento foram atualizados instantaneamente.*`
      )
      .setColor(Colors.Green)
      .setTimestamp();

    await interaction.editReply({ embeds: [replyEmbed] });

    if (config?.channels?.recrutamento) {
      guild.channels.fetch(config.channels.recrutamento)
        .then(ch => { if (ch) updateSingleGuildCard(guild, ch, targetGuild); })
        .catch(() => {});
    }

    if (config?.channels?.transferencia) {
      guild.channels.fetch(config.channels.transferencia)
        .then(ch => { if (ch) renderOrUpdateTransferPanel(guild, ch); })
        .catch(() => {});
    }

    if (config?.channels?.logs) {
      guild.channels.fetch(config.channels.logs)
        .then(ch => {
          if (ch) {
            const logEmbed = new EmbedBuilder()
              .setTitle('🎨 Guild Atualizada')
              .setDescription(
                `A legião **[${targetGuild.tag}] ${targetGuild.name}** teve configurações alteradas por <@${interaction.user.id}>:\n\n` +
                changesList.join('\n')
              )
              .setColor(updates.color ? parseInt(updates.color.replace('#', ''), 16) : Colors.Blue)
              .setTimestamp();
            ch.send({ embeds: [logEmbed] }).catch(() => {});
          }
        })
        .catch(() => {});
    }
    return;
  }

  // --- /guild-staff ---
  if (commandName === 'guild-staff') {
    await interaction.deferReply({ ephemeral: true });

    const acao = interaction.options.getString('acao');
    const targetUser = interaction.options.getUser('usuario');
    const tagInput = interaction.options.getString('tag');

    const allGuilds = getGuilds();
    let targetGuild = null;

    const isMasterAdmin = interaction.user.id === '273600843251712020' ||
      interaction.user.id === guild.ownerId ||
      interaction.member.permissions.has(PermissionFlagsBits.Administrator);

    if (tagInput) {
      targetGuild = allGuilds.find(g => g.tag.toUpperCase() === tagInput.toUpperCase().trim());
      if (!targetGuild) {
        return interaction.editReply(`❌ Nenhuma guild encontrada com a tag **[${tagInput.toUpperCase()}]**.`);
      }
    } else {
      const userGuilds = findGuildsByLeaderId(interaction.user.id);
      if (isMasterAdmin && userGuilds.length !== 1) {
        return interaction.editReply('⚙️ **Modo SuperAdmin:** Você possui passe livre para gerenciar qualquer guild! Por favor, informe o parâmetro `tag` da guild desejada (ex: `/guild-staff acao:Adicionar usuario:@Membro tag:CHP`).');
      }
      if (userGuilds.length === 0) {
        return interaction.editReply('❌ Você não é líder ou oficial de nenhuma guild registrada. Se você for da Staff Geral, forneça a opção `tag` para especificar a guild.');
      }
      if (userGuilds.length > 1) {
        const tagsList = userGuilds.map(g => `\`${g.tag}\``).join(', ');
        return interaction.editReply(`⚠️ Você faz parte da liderança de mais de uma guild (${tagsList}). Por favor, especifique o parâmetro \`tag\` da guild desejada.`);
      }
      targetGuild = userGuilds[0];
    }

    const isMainLeader = interaction.user.id === targetGuild.leaderId;
    const isStaffGeneral = isMasterAdmin || (config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff));

    if (acao === 'listar') {
      const officersList = targetGuild.officerIds && targetGuild.officerIds.length > 0
        ? targetGuild.officerIds.map(id => `• <@${id}>`).join('\n')
        : '*Nenhum oficial ou vice-líder cadastrado.*';

      const listEmbed = new EmbedBuilder()
        .setTitle(`🛡️ Staff & Liderança — [${targetGuild.tag}] ${targetGuild.name}`)
        .setColor(targetGuild.color ? parseInt(targetGuild.color.replace('#', ''), 16) : Colors.Purple)
        .addFields(
          { name: '👑 Líder Principal', value: `<@${targetGuild.leaderId}>`, inline: false },
          { name: '🎖️ Oficiais / Vice-Líderes', value: officersList, inline: false }
        )
        .setFooter({ text: 'Oficiais têm acesso ao canal de aprovações e podem aceitar/recusar membros' })
        .setTimestamp();

      return interaction.editReply({ embeds: [listEmbed] });
    }

    if (!targetUser) {
      return interaction.editReply('⚠️ Você precisa selecionar um usuário para executar esta ação.');
    }

    if (!isMainLeader && !isStaffGeneral) {
      return interaction.editReply(`❌ Permissão negada. Apenas o Líder Principal de **[${targetGuild.tag}]** (<@${targetGuild.leaderId}>) ou a Staff Geral pode alterar a liderança do clã.`);
    }

    if (acao === 'adicionar') {
      if (targetUser.id === targetGuild.leaderId) return interaction.editReply('⚠️ Este jogador já é o Líder Principal desta guild!');
      if (targetGuild.officerIds && targetGuild.officerIds.includes(targetUser.id)) return interaction.editReply('⚠️ Este jogador já está cadastrado como Oficial desta guild!');

      addGuildOfficer(targetGuild.id, targetUser.id);

      try {
        const leadershipChannels = await getGuildLeadershipChannels(guild, targetGuild);
        for (const ch of leadershipChannels) {
          await ch.permissionOverwrites.edit(targetUser, {
            ViewChannel: true,
            SendMessages: true,
            ReadMessageHistory: true
          });
        }
      } catch (err) {
        console.warn('[STAFF] Falha ao dar permissão em canais da liderança:', err.message);
      }

      try {
        const officerMember = await guild.members.fetch(targetUser.id);
        if (officerMember) {
          if (targetGuild.roleId) await officerMember.roles.add(targetGuild.roleId);
          const offRoleId = getOfficerRoleIdForGuild(targetGuild.tag, config);
          if (offRoleId) await officerMember.roles.add(offRoleId);
          if (config?.roles?.validado) await officerMember.roles.add(config.roles.validado);
        }
      } catch (err) {
        console.warn('[STAFF] Falha ao dar cargo a oficial:', err.message);
      }

      await interaction.editReply(`✅ <@${targetUser.id}> foi promovido a **Oficial / Vice-Líder** de **[${targetGuild.tag}] ${targetGuild.name}**!\nEle agora possui acesso aos canais de **aprovações**, **validação de presenças (Geena)** e à Cúpula de Líderes.`);

      if (config?.channels?.recrutamento) {
        guild.channels.fetch(config.channels.recrutamento)
          .then(ch => { if (ch) updateSingleGuildCard(guild, ch, targetGuild); }).catch(() => {});
      }

      if (config?.channels?.logs) {
        guild.channels.fetch(config.channels.logs)
          .then(ch => {
            if (ch) {
              ch.send({
                embeds: [
                  new EmbedBuilder()
                    .setTitle('🎖️ Novo Oficial de Guild Nomeado')
                    .setDescription(`• **Guild:** [${targetGuild.tag}] ${targetGuild.name}\n• **Oficial:** <@${targetUser.id}>\n• **Nomeado por:** <@${interaction.user.id}>`)
                    .setColor(Colors.Gold)
                    .setTimestamp()
                ]
              }).catch(() => {});
            }
          }).catch(() => {});
      }
      return;
    }

    if (acao === 'remover') {
      if (!targetGuild.officerIds || !targetGuild.officerIds.includes(targetUser.id)) {
        return interaction.editReply('⚠️ Este jogador não é um oficial cadastrado desta guild.');
      }

      removeGuildOfficer(targetGuild.id, targetUser.id);

      try {
        const leadershipChannels = await getGuildLeadershipChannels(guild, targetGuild);
        for (const ch of leadershipChannels) {
          await ch.permissionOverwrites.delete(targetUser.id).catch(() => {});
        }
      } catch (err) {
        console.warn('[STAFF] Falha ao remover permissões em canais da liderança:', err.message);
      }

      try {
        const targetMember = await guild.members.fetch(targetUser.id);
        if (targetMember) {
          const otherOfficerGuilds = getGuilds().filter(g => g.id !== targetGuild.id && g.officerIds && g.officerIds.includes(targetUser.id));
          if (otherOfficerGuilds.length === 0) {
            if (config?.roles?.oficial) await targetMember.roles.remove(config.roles.oficial).catch(() => {});
            if (config?.roles?.oficialScarlet2) await targetMember.roles.remove(config.roles.oficialScarlet2).catch(() => {});
            if (config?.roles?.oficialRust2) await targetMember.roles.remove(config.roles.oficialRust2).catch(() => {});
          }
        }
      } catch {}

      await interaction.editReply(`✅ <@${targetUser.id}> foi removido da Staff de **[${targetGuild.tag}] ${targetGuild.name}**.`);

      if (config?.channels?.recrutamento) {
        guild.channels.fetch(config.channels.recrutamento)
          .then(ch => { if (ch) updateSingleGuildCard(guild, ch, targetGuild); }).catch(() => {});
      }

      if (config?.channels?.logs) {
        guild.channels.fetch(config.channels.logs)
          .then(ch => {
            if (ch) {
              ch.send({
                embeds: [
                  new EmbedBuilder()
                    .setTitle('🔻 Oficial de Guild Removido')
                    .setDescription(`• **Guild:** [${targetGuild.tag}] ${targetGuild.name}\n• **Ex-Oficial:** <@${targetUser.id}>\n• **Removido por:** <@${interaction.user.id}>`)
                    .setColor(Colors.Orange)
                    .setTimestamp()
                ]
              }).catch(() => {});
            }
          }).catch(() => {});
      }
      return;
    }

    if (acao === 'transferir') {
      if (targetUser.id === targetGuild.leaderId) return interaction.editReply('⚠️ Este usuário já é o Líder Principal!');

      const oldLeaderId = targetGuild.leaderId;
      setGuildLeader(targetGuild.id, targetUser.id);

      try {
        const leadershipChannels = await getGuildLeadershipChannels(guild, targetGuild);
        for (const ch of leadershipChannels) {
          // Permissão para o novo Líder Principal
          await ch.permissionOverwrites.edit(targetUser, {
            ViewChannel: true,
            SendMessages: true,
            ReadMessageHistory: true
          }).catch(() => {});

          // Permissão para o Líder anterior (que permanece como oficial)
          const oldLeaderUser = await guild.client.users.fetch(oldLeaderId).catch(() => null);
          if (oldLeaderUser) {
            await ch.permissionOverwrites.edit(oldLeaderUser, {
              ViewChannel: true,
              SendMessages: true,
              ReadMessageHistory: true
            }).catch(() => {});
          }
        }
      } catch (err) {
        console.warn('[STAFF] Falha ao atualizar permissões na transferência:', err.message);
      }

      try {
        const newLeaderMember = await guild.members.fetch(targetUser.id);
        if (newLeaderMember) {
          if (targetGuild.roleId) await newLeaderMember.roles.add(targetGuild.roleId);
          const leadRoleId = getLeaderRoleIdForGuild(targetGuild.tag, config);
          if (leadRoleId) await newLeaderMember.roles.add(leadRoleId);
          if (config?.roles?.oficial) await newLeaderMember.roles.remove(config.roles.oficial).catch(() => {});
          if (config?.roles?.oficialScarlet2) await newLeaderMember.roles.remove(config.roles.oficialScarlet2).catch(() => {});
          if (config?.roles?.oficialRust2) await newLeaderMember.roles.remove(config.roles.oficialRust2).catch(() => {});
          if (config?.roles?.validado) await newLeaderMember.roles.add(config.roles.validado);
        }

        const oldLeaderMember = await guild.members.fetch(oldLeaderId);
        if (oldLeaderMember) {
          const otherLeaderGuilds = findGuildsByLeaderId(oldLeaderId);
          if (otherLeaderGuilds.length === 0) {
            if (config?.roles?.lider) await oldLeaderMember.roles.remove(config.roles.lider).catch(() => {});
            if (config?.roles?.liderScarlet2) await oldLeaderMember.roles.remove(config.roles.liderScarlet2).catch(() => {});
            if (config?.roles?.liderRust2) await oldLeaderMember.roles.remove(config.roles.liderRust2).catch(() => {});
          }
          const oldOffRoleId = getOfficerRoleIdForGuild(targetGuild.tag, config);
          if (oldOffRoleId) {
            await oldLeaderMember.roles.add(oldOffRoleId).catch(() => {});
          }
        }
      } catch {}

      await interaction.editReply(`👑 **Liderança transferida com sucesso!**\n<@${targetUser.id}> é agora o Líder Principal da guild **[${targetGuild.tag}] ${targetGuild.name}**.\n🎖️ <@${oldLeaderId}> foi mantido como **Oficial / Vice-Líder** com plenos poderes de aprovação de membros.`);

      if (config?.channels?.recrutamento) {
        guild.channels.fetch(config.channels.recrutamento)
          .then(ch => { if (ch) updateSingleGuildCard(guild, ch, targetGuild); }).catch(() => {});
      }

      if (config?.channels?.logs) {
        guild.channels.fetch(config.channels.logs)
          .then(ch => {
            if (ch) {
              ch.send({
                embeds: [
                  new EmbedBuilder()
                    .setTitle('👑 Liderança de Guild Transferida')
                    .setDescription(`• **Guild:** [${targetGuild.tag}] ${targetGuild.name}\n• **Novo Líder Principal:** <@${targetUser.id}>\n• **Oficial Mantido:** <@${oldLeaderId}>\n• **Autorizado por:** <@${interaction.user.id}>`)
                    .setColor(Colors.Gold)
                    .setTimestamp()
                ]
              }).catch(() => {});
            }
          }).catch(() => {});
      }
      return;
    }
  }

  // --- /guild-callers ---
  if (commandName === 'guild-callers') {
    await interaction.deferReply({ ephemeral: false });

    const acao = interaction.options.getString('acao');
    const targetUser = interaction.options.getUser('usuario');
    const tagInput = interaction.options.getString('tag');

    // 1. Identificar a guild alvo
    let targetGuild = null;
    const allGuilds = getGuilds();

    if (tagInput) {
      targetGuild = allGuilds.find(g => g.tag.toLowerCase() === tagInput.trim().toLowerCase());
      if (!targetGuild) {
        return interaction.editReply(`❌ Nenhuma guild encontrada com a tag **[${tagInput}]**.`);
      }
    } else {
      // Se não passou tag, busca guild onde o usuário é Líder Principal
      const userLeadingGuilds = allGuilds.filter(g => g.leaderId === interaction.user.id);
      if (userLeadingGuilds.length === 1) {
        targetGuild = userLeadingGuilds[0];
      } else if (userLeadingGuilds.length > 1) {
        const tagsList = userLeadingGuilds.map(g => `\`${g.tag}\``).join(', ');
        return interaction.editReply(`⚠️ Você lidera mais de uma guild (${tagsList}). Por favor, especifique o parâmetro \`tag\` da guild desejada.`);
      }
    }

    const isMasterAdmin = interaction.user.id === '273600843251712020' ||
      interaction.user.id === guild.ownerId ||
      interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    const isStaff = isMasterAdmin ||
      (config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff));

    // Se ainda não encontrou guild e for Staff
    if (!targetGuild && isStaff) {
      return interaction.editReply('⚠️ Como Staff, por favor informe a `tag` da guild que deseja gerenciar os Shout Callers.');
    }

    if (!targetGuild) {
      return interaction.editReply('❌ Você não é Líder Principal de nenhuma guild cadastrada.');
    }

    // 2. Validação estrita de Líder (Apenas o Líder Principal ou Staff podem gerenciar callers)
    const isLeader = interaction.user.id === targetGuild.leaderId;
    if (!isLeader && !isStaff) {
      return interaction.editReply(`❌ Permissão negada. Apenas o **Líder Principal** de **[${targetGuild.tag}] ${targetGuild.name}** (<@${targetGuild.leaderId}>) tem autorização para nomear os Shout Callers.`);
    }

    targetGuild.callerIds = targetGuild.callerIds || [];

    // --- AÇÃO: LISTAR ---
    if (acao === 'listar') {
      const slot1 = targetGuild.callerIds[0] ? `<@${targetGuild.callerIds[0]}>` : '*Vazio (Disponível)*';
      const slot2 = targetGuild.callerIds[1] ? `<@${targetGuild.callerIds[1]}>` : '*Vazio (Disponível)*';

      const embedList = new EmbedBuilder()
        .setTitle(`📢 Shout Callers Oficiais — [${targetGuild.tag}] ${targetGuild.name}`)
        .setDescription(
          `Estes jogadores possuem autorização especial para puxar a call no Auditório e raids, **independente do cargo base**!\n\n` +
          `• **Vaga 1 (Slot 1):** ${slot1}\n` +
          `• **Vaga 2 (Slot 2):** ${slot2}\n\n` +
          `*Limite máximo de 2 Shout Callers por guild.*`
        )
        .setColor(0x00D2D3)
        .setFooter({ text: 'Vampir Bot • Gestão de Raid Callers' })
        .setTimestamp();

      return interaction.editReply({ embeds: [embedList] });
    }

    // Para adicionar ou remover, usuário é obrigatório
    if (!targetUser) {
      return interaction.editReply(`⚠️ Você precisa selecionar o parâmetro \`usuario\` para a ação **${acao}**.`);
    }

    if (targetUser.bot) {
      return interaction.editReply('❌ Bots não podem ser nomeados como Shout Callers.');
    }

    // --- AÇÃO: ADICIONAR ---
    if (acao === 'adicionar') {
      if (targetGuild.callerIds.includes(targetUser.id)) {
        return interaction.editReply(`⚠️ O jogador <@${targetUser.id}> já é um dos Shout Callers cadastrados de **[${targetGuild.tag}]**!`);
      }

      if (targetGuild.callerIds.length >= 2) {
        const callersList = targetGuild.callerIds.map((id, idx) => `  • **Vaga ${idx+1}:** <@${id}>`).join('\n');
        return interaction.editReply(
          `⚠️ **Limite de 2 Shout Callers atingido para [${targetGuild.tag}]!**\n\n` +
          `A sua guild já preencheu todas as vagas de caller disponíveis:\n${callersList}\n\n` +
          `*Para cadastrar <@${targetUser.id}>, utilize antes \`/guild-callers acao:Remover\` para liberar uma das vagas.*`
        );
      }

      const res = addGuildCaller(targetGuild.id, targetUser.id);
      if (!res.success) {
        return interaction.editReply('❌ Erro ao registrar caller no banco de dados.');
      }

      // Conceder Cargo de Shout Caller e permissões
      try {
        const callerMember = await guild.members.fetch(targetUser.id);
        if (callerMember) {
          if (config?.roles?.caller) {
            await callerMember.roles.add(config.roles.caller);
          }
          // Garante permissão explícita no Auditório
          const chAuditorio = await getAuditorioChannel(guild, config);
          if (chAuditorio) {
            await chAuditorio.permissionOverwrites.edit(callerMember, {
              ViewChannel: true,
              Connect: true,
              Speak: true,
              PrioritySpeaker: true
            }).catch(() => {});
          }
        }
      } catch (err) {
        console.warn('[CALLER] Falha ao dar cargo/permissão a caller:', err.message);
      }

      const updatedSlots = res.guild.callerIds.map((id, idx) => `• **Vaga ${idx+1}:** <@${id}>`).join('\n');

      const embedAdd = new EmbedBuilder()
        .setTitle('📢 Novo Shout Caller Nomeado!')
        .setDescription(
          `O jogador <@${targetUser.id}> foi nomeado **Shout Caller Oficial** de **[${targetGuild.tag}] ${targetGuild.name}**!\n\n` +
          `🎙️ **Permissões Concedidas:**\n` +
          `• Aval total para falar e usar *Priority Speaker* no Auditório e nas calls de Boss/Raid.\n` +
          `• Independente do cargo atual, a voz dele não é silenciada durante as batalhas!\n\n` +
          `📋 **Ocupação das Vagas (${res.guild.callerIds.length}/2):**\n${updatedSlots}`
        )
        .setColor(0x00D2D3)
        .setFooter({ text: `Autorizado pelo Líder: ${interaction.user.tag}` })
        .setTimestamp();

      await interaction.editReply({ embeds: [embedAdd] });

      // Log no canal de auditoria
      if (config?.channels?.logs) {
        guild.channels.fetch(config.channels.logs)
          .then(ch => {
            if (ch) {
              ch.send({
                embeds: [
                  new EmbedBuilder()
                    .setTitle('📢 Shout Caller Nomeado')
                    .setDescription(`• **Guild:** [${targetGuild.tag}] ${targetGuild.name}\n• **Caller:** <@${targetUser.id}>\n• **Nomeado por:** <@${interaction.user.id}>`)
                    .setColor(0x00D2D3)
                    .setTimestamp()
                ]
              }).catch(() => {});
            }
          }).catch(() => {});
      }
      return;
    }

    // --- AÇÃO: REMOVER ---
    if (acao === 'remover') {
      if (!targetGuild.callerIds.includes(targetUser.id)) {
        return interaction.editReply(`⚠️ O jogador <@${targetUser.id}> não está cadastrado como Shout Caller de **[${targetGuild.tag}]**.`);
      }

      const res = removeGuildCaller(targetGuild.id, targetUser.id);
      if (!res.success) {
        return interaction.editReply('❌ Erro ao remover caller do banco de dados.');
      }

      // Remove permissão explícita no Auditório e cargo se não for caller de outra guilda
      try {
        const otherCallerGuilds = findGuildsByCallerId(targetUser.id);
        const callerMember = await guild.members.fetch(targetUser.id);
        if (callerMember) {
          if (otherCallerGuilds.length === 0 && config?.roles?.caller) {
            await callerMember.roles.remove(config.roles.caller).catch(() => {});
          }
          const chAuditorio = await getAuditorioChannel(guild, config);
          if (chAuditorio && otherCallerGuilds.length === 0) {
            await chAuditorio.permissionOverwrites.delete(callerMember).catch(() => {});
          }
        }
      } catch (err) {
        console.warn('[CALLER] Falha ao remover cargo/permissão de caller:', err.message);
      }

      const remainingSlots = res.guild.callerIds.length > 0
        ? res.guild.callerIds.map((id, idx) => `• **Vaga ${idx+1}:** <@${id}>`).join('\n')
        : '*Nenhum caller ativo no momento.*';

      const embedRemove = new EmbedBuilder()
        .setTitle('🔇 Shout Caller Desligado')
        .setDescription(
          `O jogador <@${targetUser.id}> não é mais Shout Caller de **[${targetGuild.tag}] ${targetGuild.name}**.\n\n` +
          `📋 **Vagas Atuais (${res.guild.callerIds.length}/2):**\n${remainingSlots}`
        )
        .setColor(Colors.DarkRed)
        .setFooter({ text: `Revogado pelo Líder: ${interaction.user.tag}` })
        .setTimestamp();

      await interaction.editReply({ embeds: [embedRemove] });

      if (config?.channels?.logs) {
        guild.channels.fetch(config.channels.logs)
          .then(ch => {
            if (ch) {
              ch.send({
                embeds: [
                  new EmbedBuilder()
                    .setTitle('🔇 Shout Caller Revogado')
                    .setDescription(`• **Guild:** [${targetGuild.tag}] ${targetGuild.name}\n• **Caller Revogado:** <@${targetUser.id}>\n• **Revogado por:** <@${interaction.user.id}>`)
                    .setColor(Colors.DarkRed)
                    .setTimestamp()
                ]
              }).catch(() => {});
            }
          }).catch(() => {});
      }
      return;
    }
  }

  // --- /guild-remover ---
  if (commandName === 'guild-remover') {
    await interaction.deferReply({ ephemeral: false });

    const targetUser = interaction.options.getUser('usuario');
    const motivo = interaction.options.getString('motivo') || 'Não especificado';
    const tagInput = interaction.options.getString('tag');

    // 1. Identificar a guild alvo
    let targetGuild = null;
    const allGuilds = getGuilds();

    if (tagInput) {
      targetGuild = allGuilds.find(g => g.tag.toLowerCase() === tagInput.trim().toLowerCase());
      if (!targetGuild) {
        return interaction.editReply(`❌ Nenhuma guild encontrada com a tag **[${tagInput}]**.`);
      }
    } else {
      // Busca guild onde o executor é Líder Principal ou Oficial
      const userLeadingGuilds = allGuilds.filter(g => 
        g.leaderId === interaction.user.id || (g.officerIds && g.officerIds.includes(interaction.user.id))
      );
      if (userLeadingGuilds.length === 1) {
        targetGuild = userLeadingGuilds[0];
      } else if (userLeadingGuilds.length > 1) {
        const tags = userLeadingGuilds.map(g => `\`${g.tag}\``).join(', ');
        return interaction.editReply(`⚠️ Você faz parte da liderança de mais de uma guild (${tags}). Especifique a tag no parâmetro \`tag\`.`);
      }
    }

    // 2. Verificação de permissões: Deve ser Líder ou Oficial daquela guild, ou Staff/Admin/Master
    const isMasterAdmin = interaction.user.id === '273600843251712020' ||
      interaction.user.id === guild.ownerId ||
      member.permissions.has(PermissionFlagsBits.Administrator);
    const isStaff = isMasterAdmin || (config?.roles?.staff && member.roles.cache.has(config.roles.staff));
    const isLider = targetGuild && targetGuild.leaderId === interaction.user.id;
    const isOficial = targetGuild && targetGuild.officerIds && targetGuild.officerIds.includes(interaction.user.id);

    if (!targetGuild) {
      if (isStaff) {
        return interaction.editReply('⚠️ Como Staff, por favor informe a tag da guild no parâmetro `tag` (ex: `/guild-remover usuario:@user tag:OLP`).');
      }
      return interaction.editReply('❌ Você não é Líder nem Oficial de nenhuma guild cadastrada.');
    }

    if (!isStaff && !isLider && !isOficial) {
      return interaction.editReply(`❌ Você não tem permissão para remover membros de **[${targetGuild.tag}] ${targetGuild.name}**.`);
    }

    // 3. Validações do jogador alvo
    if (targetUser.id === interaction.user.id) {
      return interaction.editReply('❌ Você não pode remover a si mesmo da sua própria guild.');
    }

    if (targetUser.id === targetGuild.leaderId) {
      return interaction.editReply('❌ Não é possível remover o Líder Principal da guild.');
    }

    const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);
    if (!targetMember) {
      return interaction.editReply('❌ Jogador não encontrado no servidor do Discord.');
    }

    const hasGuildRole = targetGuild.roleId && targetMember.roles.cache.has(targetGuild.roleId);
    if (!hasGuildRole) {
      return interaction.editReply(`❌ O jogador <@${targetUser.id}> não possui o cargo da guild **[${targetGuild.tag}] ${targetGuild.name}**.`);
    }

    // 4. Efetuar a remoção de cargos
    let rolesRemoved = [];
    try {
      // Remove o cargo da guild
      await targetMember.roles.remove(targetGuild.roleId);
      rolesRemoved.push(targetGuild.roleId);

      // Se for Oficial da guild, remove da lista de oficiais
      if (targetGuild.officerIds && targetGuild.officerIds.includes(targetUser.id)) {
        targetGuild.officerIds = targetGuild.officerIds.filter(id => id !== targetUser.id);
        saveGuilds(allGuilds);

        // Se não for oficial em nenhuma outra guild, remove cargo de Oficial
        const isOfficerElsewhere = allGuilds.some(g => g.id !== targetGuild.id && g.officerIds?.includes(targetUser.id));
        if (!isOfficerElsewhere && config?.roles?.oficial && targetMember.roles.cache.has(config.roles.oficial)) {
          await targetMember.roles.remove(config.roles.oficial).catch(() => {});
          rolesRemoved.push(config.roles.oficial);
        }

        // Remove permissões no canal de aprovações
        if (targetGuild.approvalsChannelId) {
          try {
            const chAprov = await guild.channels.fetch(targetGuild.approvalsChannelId);
            if (chAprov) await chAprov.permissionOverwrites.delete(targetUser.id).catch(() => {});
          } catch {}
        }
      }

      // Se for Shout Caller da guild, remove
      if (targetGuild.callerIds && targetGuild.callerIds.includes(targetUser.id)) {
        targetGuild.callerIds = targetGuild.callerIds.filter(id => id !== targetUser.id);
        saveGuilds(allGuilds);

        const isCallerElsewhere = allGuilds.some(g => g.id !== targetGuild.id && g.callerIds?.includes(targetUser.id));
        if (!isCallerElsewhere && config?.roles?.caller && targetMember.roles.cache.has(config.roles.caller)) {
          await targetMember.roles.remove(config.roles.caller).catch(() => {});
          rolesRemoved.push(config.roles.caller);
        }
      }

      // Se não pertencer a NENHUMA outra guild da Coalizão, remove Player Validado (revertendo a visitante)
      const otherGuildRoles = allGuilds.filter(g => g.id !== targetGuild.id).map(g => g.roleId);
      const hasOtherGuild = targetMember.roles.cache.some(r => otherGuildRoles.includes(r.id));
      if (!hasOtherGuild && config?.roles?.validado && targetMember.roles.cache.has(config.roles.validado)) {
        await targetMember.roles.remove(config.roles.validado).catch(() => {});
        rolesRemoved.push(config.roles.validado);
      }
    } catch (err) {
      console.error('[ERRO] Falha ao remover cargos do membro:', err);
      return interaction.editReply(`❌ Erro ao remover cargos do membro: ${err.message}`);
    }

    // 5. Atualizar cards e estatísticas
    if (config?.channels?.recrutamento) {
      guild.channels.fetch(config.channels.recrutamento).then(ch => {
        if (ch) updateSingleGuildCard(guild, ch, targetGuild);
      }).catch(() => {});
    }
    refreshServerStats(interaction.client).catch(() => {});

    // 6. Mensagem de confirmação
    const embedKick = new EmbedBuilder()
      .setTitle('🚪 Membro Desligado da Guild')
      .setDescription(
        `O jogador <@${targetUser.id}> foi removido de **[${targetGuild.tag}] ${targetGuild.name}**.\n\n` +
        `• **Jogador:** <@${targetUser.id}> (\`${targetUser.id}\`)\n` +
        `• **Guild:** \`[${targetGuild.tag}] ${targetGuild.name}\`\n` +
        `• **Motivo:** ${motivo}\n` +
        `• **Removido por:** <@${interaction.user.id}>\n\n` +
        `ℹ️ *O cargo de legião foi revogado e o contador do painel de recrutamento foi atualizado.*`
      )
      .setColor(Colors.Orange)
      .setTimestamp();

    await interaction.editReply({ embeds: [embedKick] });

    // Notificar o membro na DM com mensagem educada
    try {
      await targetUser.send({
        embeds: [
          new EmbedBuilder()
            .setTitle(`🚪 Desligamento de Legião — [${targetGuild.tag}] ${targetGuild.name}`)
            .setDescription(
              `Olá! Você foi desvinculado da legião **[${targetGuild.tag}] ${targetGuild.name}** no servidor **Vampir - Rust 2**.\n\n` +
              `• **Motivo informado:** ${motivo}\n` +
              `• **Liderança responsável:** <@${interaction.user.id}>\n\n` +
              `Caso queira ingressar em outra legião parceira, você pode se candidatar novamente através do canal <#${config.channels.recrutamento}>.`
            )
            .setColor(Colors.DarkRed)
            .setTimestamp()
        ]
      }).catch(() => {});
    } catch {}

    // Enviar log
    if (config?.channels?.logs) {
      guild.channels.fetch(config.channels.logs).then(ch => {
        if (ch) ch.send({ embeds: [embedKick] }).catch(() => {});
      }).catch(() => {});
    }

    return;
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

  // --- /boss-respawn ---
  if (commandName === 'boss-respawn') {
    await interaction.deferReply({ ephemeral: true });

    const bossId = interaction.options.getString('boss');
    const horarioStr = interaction.options.getString('horario');

    const targetDate = parseTimeInput(horarioStr);
    if (!targetDate) {
      return interaction.editReply('❌ Formato de horário inválido! Utilize formato exato como `18:30`, `21:46` ou relativo como `45m`, `1h 30m`.');
    }

    const bossData = getBossData();
    const boss = bossData.mapBosses.find(b => b.id === bossId);
    if (!boss) return interaction.editReply('❌ Boss não encontrado.');

    boss.status = 'dead';
    boss.spawnedAt = null;
    boss.nextSpawn = targetDate.toISOString();
    boss.alertsSent = {};
    saveBossData(bossData);

    const ts = Math.floor(targetDate.getTime() / 1000);

    if (config?.channels?.boss) {
      guild.channels.fetch(config.channels.boss).then(ch => {
        if (ch) renderOrUpdateBossPanel(guild, ch);
      }).catch(() => {});
    }

    if (config?.channels?.logs) {
      guild.channels.fetch(config.channels.logs).then(ch => {
        if (ch) {
          ch.send({
            embeds: [
              new EmbedBuilder()
                .setTitle('⏳ Respawn de Boss Agendado')
                .setDescription(`O jogador <@${interaction.user.id}> registrou o respawn de **[Nv. ${boss.level}] ${boss.name}** para <t:${ts}:t> (<t:${ts}:R>).`)
                .setColor(Colors.Gold)
                .setTimestamp()
            ]
          }).catch(() => {});
        }
      }).catch(() => {});
    }

    const embedRespawn = new EmbedBuilder()
      .setTitle('⏳ Respawn de Boss Registrado!')
      .setDescription(
        `• **Boss:** [Nv. ${boss.level}] **${boss.name}**\n` +
        `• **Local:** \`${boss.territory} — ${boss.location}\`\n` +
        `• **Próximo Respawn:** <t:${ts}:t> (<t:${ts}:R>)\n\n` +
        `*O painel em <#${config.channels.boss}> foi atualizado. Alertas automáticos serão enviados em <#${config.channels.alertasBoss || config.channels.anuncios}> faltando 30m, 5m e no spawn!*`
      )
      .setColor(Colors.Green)
      .setTimestamp();

    return interaction.editReply({ embeds: [embedRespawn] });
  }

  // --- /boss-morto ---
  if (commandName === 'boss-morto') {
    await interaction.deferReply({ ephemeral: true });

    const bossId = interaction.options.getString('boss');
    const respawnStr = interaction.options.getString('respawn');

    const bossData = getBossData();
    const boss = bossData.mapBosses.find(b => b.id === bossId);
    if (!boss) return interaction.editReply('❌ Boss não encontrado.');

    boss.status = 'dead';
    boss.spawnedAt = null;
    boss.alertsSent = {};

    let ts = null;
    if (boss.schedule && boss.schedule.length > 0) {
      const sched = getFixedScheduleStatus(boss.schedule);
      boss.nextSpawn = sched.nextSpawn.toISOString();
      ts = Math.floor(sched.nextSpawn.getTime() / 1000);
    } else if (respawnStr) {
      const targetDate = parseTimeInput(respawnStr);
      if (targetDate) {
        boss.nextSpawn = targetDate.toISOString();
        ts = Math.floor(targetDate.getTime() / 1000);
      }
    } else {
      boss.nextSpawn = null;
    }
    saveBossData(bossData);

    if (config?.channels?.boss) {
      guild.channels.fetch(config.channels.boss).then(ch => {
        if (ch) renderOrUpdateBossPanel(guild, ch);
      }).catch(() => {});
    }

    const desc = ts
      ? `• **Boss:** [Nv. ${boss.level}] **${boss.name}**\n• **Status:** 🔴 MORTO\n• **Respawn previsto:** <t:${ts}:t> (<t:${ts}:R>)` + (boss.schedule ? ` *(Fixo diário: ${boss.schedule.join(' • ')})*` : '')
      : `• **Boss:** [Nv. ${boss.level}] **${boss.name}**\n• **Status:** 🔴 MORTO\n• *(Utilize \`/boss-respawn\` assim que tiver o horário do mapa)*`;

    const embedMorto = new EmbedBuilder()
      .setTitle('☠️ Boss Marcado como Derrotado')
      .setDescription(desc)
      .setColor(Colors.DarkRed)
      .setTimestamp();

    return interaction.editReply({ embeds: [embedMorto] });
  }

  // --- /boss-vivo ---
  if (commandName === 'boss-vivo') {
    await interaction.deferReply({ ephemeral: true });

    const bossId = interaction.options.getString('boss');
    const bossData = getBossData();
    const boss = bossData.mapBosses.find(b => b.id === bossId);
    if (!boss) return interaction.editReply('❌ Boss não encontrado.');

    boss.status = 'alive';
    boss.spawnedAt = new Date().toISOString();
    boss.nextSpawn = null;
    boss.alertsSent = {};
    saveBossData(bossData);

    if (config?.channels?.boss) {
      guild.channels.fetch(config.channels.boss).then(ch => {
        if (ch) renderOrUpdateBossPanel(guild, ch);
      }).catch(() => {});
    }

    const embedVivo = new EmbedBuilder()
      .setTitle('🟢 Boss Marcado como VIVO / SPAWNADO')
      .setDescription(
        `• **Boss:** [Nv. ${boss.level}] **${boss.name}**\n` +
        `• **Local:** \`${boss.territory} — ${boss.location}\`\n` +
        `• **Status:** 🟢 **VIVO NO MAPA**\n\n` +
        `⏱️ *O status permanecerá como VIVO durante a janela de 10 minutos e voltará automaticamente para MORTO.*`
      )
      .setColor(Colors.Green)
      .setTimestamp();

    return interaction.editReply({ embeds: [embedVivo] });
  }

  // --- /boss-painel ---
  if (commandName === 'boss-painel') {
    await interaction.deferReply({ ephemeral: true });

    if (config?.channels?.boss) {
      const chBoss = await guild.channels.fetch(config.channels.boss).catch(() => null);
      if (chBoss) {
        await renderOrUpdateBossPanel(guild, chBoss);
        return interaction.editReply('✅ Painel de Boss Timers atualizado com sucesso em <#' + chBoss.id + '>!');
      }
    }
    return interaction.editReply('❌ Canal de boss timers não configurado.');
  }

  // --- /listar-guilds ---
  if (commandName === 'listar-guilds') {
    const guildsList = getGuilds();
    if (guildsList.length === 0) {
      return interaction.reply({ content: 'Nenhuma guild cadastrada ainda no sistema.', ephemeral: true });
    }

    const embed = new EmbedBuilder()
      .setTitle('🏰 Guilds Parceiras Cadastradas')
      .setColor(Colors.DarkBlue)
      .setDescription(
        guildsList.map(g => `• **[${g.tag}] ${g.name}** — Líder: <@${g.leaderId}> (Cargo: <@&${g.roleId}>)`).join('\n\n')
      );

    return interaction.reply({ embeds: [embed], ephemeral: true });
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

    const isMasterAdmin = interaction.user.id === '273600843251712020' ||
      interaction.user.id === guild.ownerId ||
      interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    const isStaff = isMasterAdmin || (config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff));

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

  // --- /criar-guild ---
  if (commandName === 'criar-guild') {
    await interaction.deferReply({ ephemeral: true });

    const nome = interaction.options.getString('nome').trim();
    const tag = interaction.options.getString('tag').toUpperCase().trim();
    const liderUser = interaction.options.getUser('lider');
    const servidor = interaction.options.getString('servidor') || 'Scarlet 2';
    const descricao = interaction.options.getString('descricao') || 'Legião oficial da Coalizão Blackout.';
    const corInput = interaction.options.getString('cor') || '#9B59B6';
    const iconeUrl = interaction.options.getString('icone_url') || null;
    const validColor = parseHexColor(corInput);

    const guildSlug = `guild_${Date.now()}`;

    try {
      const roleGuild = await guild.roles.create({
        name: `[🏰] [${tag}] ${nome}`,
        color: validColor,
        hoist: true,
        reason: `Cargo da Guild ${nome}`
      });

      const liderMember = await guild.members.fetch(liderUser.id);
      if (liderMember) {
        await liderMember.roles.add(roleGuild);
        const leadRoleId = getLeaderRoleIdForGuild(servidor, config);
        if (leadRoleId) await liderMember.roles.add(leadRoleId);
        if (config?.roles?.validado) await liderMember.roles.add(config.roles.validado);
      }

      const everyoneRole = guild.roles.everyone;
      const staffRoleId = config?.roles?.staff;
      const validadoRoleId = config?.roles?.validado;

      const categoryGuild = await guild.channels.create({
        name: `🏰 │ [${tag}] ${nome}`,
        type: ChannelType.GuildCategory,
        permissionOverwrites: [
          { id: everyoneRole.id, deny: [PermissionFlagsBits.ViewChannel] },
          ...(validadoRoleId ? [{ id: validadoRoleId, deny: [PermissionFlagsBits.ViewChannel] }] : []),
          ...(staffRoleId ? [{ id: staffRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }] : []),
          {
            id: roleGuild.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.AttachFiles,
              PermissionFlagsBits.Connect,
              PermissionFlagsBits.Speak
            ]
          }
        ]
      });

      const chAprovacoes = await guild.channels.create({
        name: '📋・aprovações',
        type: ChannelType.GuildText,
        parent: categoryGuild.id,
        permissionOverwrites: [
          { id: everyoneRole.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: roleGuild.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: liderUser.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
          ...(staffRoleId ? [{ id: staffRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }] : [])
        ]
      });

      const chChatInterno = await guild.channels.create({
        name: '💬・chat-interno',
        type: ChannelType.GuildText,
        parent: categoryGuild.id
      });

      const chAvisos = await guild.channels.create({
        name: '📢・avisos-internos',
        type: ChannelType.GuildText,
        parent: categoryGuild.id
      });

      const chValidacaoGeena = await guild.channels.create({
        name: '✅・validação-geena',
        type: ChannelType.GuildText,
        parent: categoryGuild.id,
        permissionOverwrites: [
          { id: everyoneRole.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: roleGuild.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: liderUser.id, type: 1, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
          ...(staffRoleId ? [{ id: staffRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }] : []),
          { id: guild.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ManageMessages] }
        ]
      });

      const chVozSquad = await guild.channels.create({
        name: '🔊・Squad 1',
        type: ChannelType.GuildVoice,
        parent: categoryGuild.id,
        userLimit: 0
      });

      // Configura permissões nos canais da Coalizão para a nova guild
      try {
        const comCatId = config?.categories?.comunidade;
        if (comCatId) {
          const catCom = await guild.channels.fetch(comCatId).catch(() => null);
          if (catCom) await catCom.permissionOverwrites.edit(roleGuild.id, { ViewChannel: true }).catch(() => {});
        }

        const chAud = await getAuditorioChannel(guild, config);
        if (chAud) await chAud.permissionOverwrites.edit(roleGuild.id, { ViewChannel: true, Connect: true }).catch(() => {});

        if (config?.channels?.checkinGeena) {
          const chCheck = await guild.channels.fetch(config.channels.checkinGeena).catch(() => null);
          if (chCheck) await chCheck.permissionOverwrites.edit(roleGuild.id, { ViewChannel: true, SendMessages: true, AttachFiles: true, ReadMessageHistory: true }).catch(() => {});
        }

        if (config?.channels?.painelPresencas) {
          const chP = await guild.channels.fetch(config.channels.painelPresencas).catch(() => null);
          if (chP) await chP.permissionOverwrites.edit(roleGuild.id, { ViewChannel: true, ReadMessageHistory: true, SendMessages: false }).catch(() => {});
        }
      } catch (err) {
        console.warn('[CRIAR-GUILD] Aviso ao ajustar permissões de coalizão:', err.message);
      }

      const newGuildData = {
        id: guildSlug,
        name: nome,
        tag,
        server: servidor,
        leaderId: liderUser.id,
        roleId: roleGuild.id,
        categoryId: categoryGuild.id,
        approvalsChannelId: chAprovacoes.id,
        chatChannelId: chChatInterno.id,
        attendanceValidationChannelId: chValidacaoGeena.id,
        description: descricao,
        color: corInput,
        iconUrl: iconeUrl,
        createdAt: new Date().toISOString()
      };

      addGuild(newGuildData);
      await syncRoleHierarchy(guild, config, getGuilds()).catch(() => {});
      if (typeof broadcastGuildsUpdate === 'function') broadcastGuildsUpdate();
      refreshServerStats(interaction.client).catch(() => {});

      await interaction.editReply(
        `✅ **Guild [${tag}] ${nome} cadastrada com sucesso!**\n` +
        `• Cargo criado: <@&${roleGuild.id}>\n` +
        `• Categoria criada: <#${categoryGuild.id}>\n` +
        `• Canal de aprovações privado do líder: <#${chAprovacoes.id}>\n` +
        `• Painel de recrutamento público atualizado!`
      );

      if (config?.channels?.recrutamento) {
        guild.channels.fetch(config.channels.recrutamento).then(ch => {
          if (ch) renderRecruitmentPanel(guild, ch);
        }).catch(() => {});
      }

      if (config?.channels?.transferencia) {
        guild.channels.fetch(config.channels.transferencia).then(ch => {
          if (ch) renderOrUpdateTransferPanel(guild, ch);
        }).catch(() => {});
      }

      if (config?.channels?.logs) {
        guild.channels.fetch(config.channels.logs).then(ch => {
          if (ch) {
            ch.send({
              embeds: [
                new EmbedBuilder()
                  .setTitle('🛡️ Nova Guild Homologada')
                  .setDescription(`A guild **[${tag}] ${nome}** foi criada com sucesso no servidor!\n• **Líder:** <@${liderUser.id}>\n• **Cargo:** <@&${roleGuild.id}>\n• **Canal de Aplicações:** <#${chAprovacoes.id}>`)
                  .setColor(Colors.Green)
                  .setTimestamp()
              ]
            }).catch(() => {});
          }
        }).catch(() => {});
      }
    } catch (err) {
      console.error('[ERRO] Falha ao criar guild:', err);
      return interaction.editReply(`❌ Ocorreu um erro ao criar a guild: ${err.message}`);
    }
  }

  // --- /deletar-guild & /remover-guild ---
  if (commandName === 'deletar-guild' || commandName === 'remover-guild') {
    await interaction.deferReply({ ephemeral: true });

    const isMasterAdmin = interaction.user.id === '273600843251712020' ||
      interaction.user.id === guild.ownerId ||
      interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    const isStaff = isMasterAdmin || (config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff));

    if (!isStaff) {
      return interaction.editReply('❌ Permissão negada. Apenas Administradores e a Staff Geral podem deletar uma guild parceira.');
    }

    const tagInput = interaction.options.getString('tag');
    const deletarDiscord = interaction.options.getBoolean('deletar_discord') ?? true;

    const allGuilds = getGuilds();
    const targetGuild = allGuilds.find(g => g.tag.toUpperCase() === tagInput.toUpperCase().trim());

    if (!targetGuild) {
      return interaction.editReply(`❌ Nenhuma guild encontrada com a tag **[${tagInput.toUpperCase().trim()}]**.`);
    }

    try {
      const deletedDetails = [];

      // 1. Limpeza no Discord (Canais, Categoria e Cargo)
      if (deletarDiscord) {
        // A. Canais da categoria
        if (targetGuild.categoryId) {
          const allChannels = await guild.channels.fetch().catch(() => null);
          if (allChannels) {
            const guildChannels = allChannels.filter(c => c && c.parentId === targetGuild.categoryId);
            for (const [, ch] of guildChannels) {
              await ch.delete('Exclusão de guild da Coalizão').catch(() => {});
            }
          }
          const cat = await guild.channels.fetch(targetGuild.categoryId).catch(() => null);
          if (cat) {
            await cat.delete('Exclusão de guild da Coalizão').catch(() => {});
            deletedDetails.push('• Categoria e canais internos apagados');
          }
        }

        // B. Cargo da Guild e limpeza de Player Validado nos membros
        const otherGuildRoles = allGuilds
          .filter(g => g.id !== targetGuild.id)
          .map(g => g.roleId)
          .filter(Boolean);
        const validadoRoleId = config?.roles?.validado;
        let validadosRemovidos = 0;

        if (targetGuild.roleId) {
          const role = await guild.roles.fetch(targetGuild.roleId).catch(() => null);
          if (role) {
            // Garante que todos os membros estejam em cache
            await guild.members.fetch().catch(() => {});
            const roleMembers = role.members;

            for (const [, m] of roleMembers) {
              if (m.user.bot) continue;
              if (m.id === '273600843251712020' || m.id === guild.ownerId) continue;
              if (config?.roles?.staff && m.roles.cache.has(config.roles.staff)) continue;

              const hasOtherGuild = m.roles.cache.some(r => otherGuildRoles.includes(r.id));
              if (!hasOtherGuild) {
                if (validadoRoleId && m.roles.cache.has(validadoRoleId)) {
                  await m.roles.remove(validadoRoleId).catch(() => {});
                  validadosRemovidos++;
                }
                if (config?.roles?.caller && m.roles.cache.has(config.roles.caller)) {
                  const isCallerElsewhere = allGuilds.some(g => g.id !== targetGuild.id && g.callerIds?.includes(m.id));
                  if (!isCallerElsewhere) {
                    await m.roles.remove(config.roles.caller).catch(() => {});
                  }
                }
              }
            }

            await role.delete('Exclusão de guild da Coalizão').catch(() => {});
            deletedDetails.push(`• Cargo da guild removido`);
            if (validadosRemovidos > 0) {
              deletedDetails.push(`• Cargo de Player Validado removido de ${validadosRemovidos} membro(s) que ficaram sem guild`);
            }
          }
        }

        // C. Card no canal de recrutamento
        if (targetGuild.recruitmentMessageId && config?.channels?.recrutamento) {
          const chRec = await guild.channels.fetch(config.channels.recrutamento).catch(() => null);
          if (chRec) {
            const cardMsg = await chRec.messages.fetch(targetGuild.recruitmentMessageId).catch(() => null);
            if (cardMsg) await cardMsg.delete().catch(() => {});
          }
        }

        // D. Atualizar cargos de Líder e Oficiais se não liderarem outras guilds
        if (targetGuild.leaderId) {
          const otherLeaderGuilds = allGuilds.filter(g => g.id !== targetGuild.id && g.leaderId === targetGuild.leaderId);
          const leaderMember = await guild.members.fetch(targetGuild.leaderId).catch(() => null);
          if (leaderMember && !leaderMember.user.bot && leaderMember.id !== '273600843251712020' && leaderMember.id !== guild.ownerId) {
            if (otherLeaderGuilds.length === 0 && config?.roles?.lider) {
              await leaderMember.roles.remove(config.roles.lider).catch(() => {});
            }
            const hasOtherGuild = leaderMember.roles.cache.some(r => otherGuildRoles.includes(r.id));
            if (!hasOtherGuild && (!config?.roles?.staff || !leaderMember.roles.cache.has(config.roles.staff))) {
              if (validadoRoleId && leaderMember.roles.cache.has(validadoRoleId)) {
                await leaderMember.roles.remove(validadoRoleId).catch(() => {});
              }
            }
          }
        }
        if (targetGuild.officerIds && targetGuild.officerIds.length > 0) {
          for (const offId of targetGuild.officerIds) {
            const otherOfficerGuilds = allGuilds.filter(g => g.id !== targetGuild.id && g.officerIds && g.officerIds.includes(offId));
            const offMember = await guild.members.fetch(offId).catch(() => null);
            if (offMember && !offMember.user.bot && offMember.id !== '273600843251712020' && offMember.id !== guild.ownerId) {
              if (otherOfficerGuilds.length === 0 && config?.roles?.oficial) {
                await offMember.roles.remove(config.roles.oficial).catch(() => {});
              }
              const hasOtherGuild = offMember.roles.cache.some(r => otherGuildRoles.includes(r.id));
              if (!hasOtherGuild && (!config?.roles?.staff || !offMember.roles.cache.has(config.roles.staff))) {
                if (validadoRoleId && offMember.roles.cache.has(validadoRoleId)) {
                  await offMember.roles.remove(validadoRoleId).catch(() => {});
                }
              }
            }
          }
        }
      }

      // 2. Remoção do Banco de Dados e Cache
      removeGuild(targetGuild.id);
      if (typeof broadcastGuildsUpdate === 'function') broadcastGuildsUpdate();
      refreshServerStats(interaction.client).catch(() => {});

      // 3. Atualizar Painéis Públicos
      if (config?.channels?.recrutamento) {
        guild.channels.fetch(config.channels.recrutamento).then(ch => {
          if (ch) renderRecruitmentPanel(guild, ch);
        }).catch(() => {});
      }

      if (config?.channels?.transferencia) {
        guild.channels.fetch(config.channels.transferencia).then(ch => {
          if (ch) renderOrUpdateTransferPanel(guild, ch);
        }).catch(() => {});
      }

      if (config?.channels?.painelPresencas) {
        guild.channels.fetch(config.channels.painelPresencas).then(ch => {
          if (ch) renderOrUpdatePresencePanel(guild, ch);
        }).catch(() => {});
      }

      // 4. Log de auditoria
      if (config?.channels?.logs) {
        guild.channels.fetch(config.channels.logs).then(ch => {
          if (ch) {
            ch.send({
              embeds: [
                new EmbedBuilder()
                  .setTitle('🗑️ Guild Removida da Coalizão')
                  .setDescription(
                    `A guild **[${targetGuild.tag}] ${targetGuild.name}** foi permanentemente removida da Coalizão!\n\n` +
                    `• **Ex-Líder:** <@${targetGuild.leaderId}>\n` +
                    `• **Executado por:** <@${interaction.user.id}>\n` +
                    `• **Canais e Cargos:** ${deletarDiscord ? 'Deletados do Discord' : 'Mantidos no Discord'}`
                  )
                  .setColor(Colors.DarkRed)
                  .setTimestamp()
              ]
            }).catch(() => {});
          }
        }).catch(() => {});
      }

      const replyEmbed = new EmbedBuilder()
        .setTitle(`🗑️ Guild [${targetGuild.tag}] ${targetGuild.name} Deletada!`)
        .setDescription(
          `A legião **[${targetGuild.tag}] ${targetGuild.name}** foi permanentemente removida do sistema e do banco de dados!\n\n` +
          (deletedDetails.length > 0 ? deletedDetails.join('\n') + '\n\n' : '\n') +
          `• Painel de recrutamento e central de transferências sincronizados!\n` +
          `• Estatísticas do servidor recalculadas.`
        )
        .setColor(Colors.Red)
        .setTimestamp();

      return interaction.editReply({ embeds: [replyEmbed] });
    } catch (err) {
      console.error('[DELETAR-GUILD] Erro ao remover guild:', err);
      return interaction.editReply(`❌ Ocorreu um erro ao deletar a guild: ${err.message}`);
    }
  }

  // --- /presenca (Submissão Individual com Print) ---
  if (commandName === 'presenca') {
    const printAttachment = interaction.options.getAttachment('print');
    const rawTipo = interaction.options.getString('tipo');
    const dono = interaction.options.getUser('dono');
    const evento = interaction.options.getString('evento');
    const observacao = interaction.options.getString('observacao');

    if (!printAttachment) {
      return interaction.reply({
        content: '❌ É obrigatório anexar o print da tela do jogo comprovando sua presença!',
        ephemeral: true
      });
    }

    const contentType = printAttachment.contentType || '';
    if (!contentType.startsWith('image/') && !printAttachment.name.match(/\.(png|jpg|jpeg|webp)$/i)) {
      return interaction.reply({
        content: '❌ O arquivo anexado deve ser uma imagem válida (PNG, JPG, WEBP)!',
        ephemeral: true
      });
    }

    // Se marcou piloto explicitamente mas não passou o dono
    if (rawTipo === 'piloto' && !dono) {
      return interaction.reply({
        content: '❌ Como você selecionou **Piloto**, é obrigatório marcar o **Dono do Personagem** no campo `dono`!',
        ephemeral: true
      });
    }

    // Identifica se é piloto: ou marcou piloto com dono, ou indicou um dono diferente de si mesmo
    const isPilot = rawTipo === 'piloto' || (dono && dono.id !== member.id);
    const ownerUser = isPilot ? dono : null;

    await interaction.deferReply({ ephemeral: true });

    const result = await submitAttendance({
      discordGuild: guild,
      submitterMember: member,
      isPilot,
      ownerUser,
      printUrl: printAttachment.url,
      eventKey: evento,
      note: observacao
    });

    if (!result.success) {
      return interaction.editReply(result.error);
    }

    const embedSuccess = new EmbedBuilder()
      .setTitle('📸 Comprovante de Presença Enviado com Sucesso!')
      .setDescription(
        `Sua presença no evento **${result.submission.eventName}** foi submetida!\n\n` +
        `👤 **Tipo de Presença:** ${result.submission.isPilot ? '🎮 Piloto' : '🛡️ Titular'}\n` +
        `👑 **Beneficiário (Dono da Conta):** <@${result.submission.ownerUserId}>\n` +
        `🏰 **Guild Responsável:** \`[${result.targetGuild.tag}] ${result.targetGuild.name}\`\n\n` +
        `⏳ *O print foi encaminhado para o canal interno da liderança da sua guild. Assim que for validado, você receberá a confirmação!*`
      )
      .setColor(Colors.Green)
      .setThumbnail(printAttachment.url)
      .setFooter({ text: `ID da Submissão: ${result.submission.id}` })
      .setTimestamp();

    return interaction.editReply({ embeds: [embedSuccess] });
  }

  // --- /estender-presenca (Staff e Líderes) ---
  if (commandName === 'estender-presenca') {
    const isStaff = member.permissions.has(PermissionFlagsBits.Administrator) ||
                    (config?.roles?.staff && member.roles.cache.has(config.roles.staff));
    const isLider = memberHasLeaderRole(member, config);
    const isOficial = memberHasOfficerRole(member, config);

    if (!isStaff && !isLider && !isOficial) {
      return interaction.reply({
        content: '❌ **Permissão negada:** Apenas a Staff, Líderes de Guild e Oficiais podem estender o tempo do check-in.',
        ephemeral: true
      });
    }

    const minutos = interaction.options.getInteger('minutos') || 30;
    const motivo = interaction.options.getString('motivo') || '';

    await interaction.deferReply({ ephemeral: false });

    const result = extendGeenaWindow({
      minutes: minutos,
      executorUser: interaction.user,
      reason: motivo
    });

    // Atualiza o banner do canal de check-in imediatamente
    if (config?.channels?.checkinGeena) {
      const chCheckin = await guild.channels.fetch(config.channels.checkinGeena).catch(() => null);
      if (chCheckin) await renderOrUpdateCheckinBanner(guild, chCheckin).catch(() => {});
    }

    const embedExt = new EmbedBuilder()
      .setTitle('⏳ JANELA DE CHECK-IN ESTENDIDA COM SUCESSO!')
      .setDescription(
        `A janela de marcação de presença para **${result.name}** foi prorrogada!\n\n` +
        `⏱️ **Tempo Adicionado:** \`+${minutos} minutos\`\n` +
        `🔒 **Novo Horário de Fechamento:** às **${result.closesAt}** (Restam ~**${result.minutesTotalLeft} minutos**)\n` +
        `🛡️ **Autorizado por:** <@${interaction.user.id}>\n` +
        (motivo ? `📝 **Motivo:** *${motivo}*\n` : '') +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `*O banner em <#${config?.channels?.checkinGeena}> já foi atualizado com o novo tempo.*`
      )
      .setColor(Colors.Green)
      .setTimestamp();

    return interaction.editReply({ embeds: [embedExt] });
  }

  // --- /presenca-painel (Staff/Admin) ---
  if (commandName === 'presenca-painel') {
    if (!member.permissions.has(PermissionFlagsBits.Administrator) && !member.roles.cache.has(config.roles.staff)) {
      return interaction.reply({ content: '❌ Apenas a Staff pode forçar a atualização do painel.', ephemeral: true });
    }
    await interaction.deferReply({ ephemeral: true });
    await renderOrUpdatePresencePanel(guild);
    return interaction.editReply('✅ Painel de presenças de Geena atualizado com sucesso!');
  }

  // --- /presenca-dkp-auditorio ---
  if (commandName === 'presenca-dkp-auditorio') {
    // Verificação de permissões: Staff, Líder ou Oficial
    const isStaff = member.roles.cache.has(config.roles.staff) || member.permissions.has(PermissionFlagsBits.Administrator);
    const isLider = member.roles.cache.has(config.roles.lider);
    const isOficial = member.roles.cache.has(config.roles.oficial);

    if (!isStaff && !isLider && !isOficial) {
      return interaction.reply({
        content: '❌ **Permissão negada:** Apenas Líderes de Guild, Oficiais ou Staff podem registrar presença.',
        ephemeral: true
      });
    }

    await interaction.deferReply({ ephemeral: false });

    // Localizar canal do Auditório
    const chAuditorio = await getAuditorioChannel(guild, config);

    if (!chAuditorio || !chAuditorio.isVoiceBased()) {
      return interaction.editReply('❌ Canal de voz do Auditório não foi encontrado.');
    }

    const eventChoice = interaction.options.getString('evento');
    const customDkp = interaction.options.getInteger('dkp_manual');
    const motivo = interaction.options.getString('motivo');

    const result = await recordAttendance({
      voiceChannel: chAuditorio,
      eventChoice,
      customDkp,
      executorUser: interaction.user,
      note: motivo
    });

    if (!result.success) {
      return interaction.editReply(`❌ ${result.error}`);
    }

    // Montar lista de participantes com formatação limpa
    let membersDesc = result.members.map(m => `• <@${m.id}> ➔ \`${m.newTotal} DKP\` (+${result.dkpAwarded})`).join('\n');
    if (membersDesc.length > 3000) {
      membersDesc = membersDesc.slice(0, 3000) + `\n... e mais ${result.totalCount - 40} jogadores.`;
    }

    const embedPresenca = new EmbedBuilder()
      .setTitle('👑 REGISTRO DE PRESENÇA ┃ DKP COALIZÃO')
      .setDescription(
        `Presença computada com sucesso para todos os integrantes no Auditório!\n\n` +
        `⚔️ **Evento:** \`${result.eventName}\`\n` +
        `💎 **Pontuação Creditada:** \`+${result.dkpAwarded} DKP\` para cada jogador\n` +
        `👥 **Total de Presentes:** \`${result.totalCount} membros\`\n` +
        `🛡️ **Registrado por:** <@${interaction.user.id}>\n` +
        (motivo ? `📝 **Observação:** ${motivo}\n` : '') +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `### 📋 Integrantes Presentes:\n${membersDesc}`
      )
      .setColor(Colors.Gold)
      .setFooter({ text: 'Vampir DKP System • Auditório Boss Geena' })
      .setTimestamp();

    await interaction.editReply({ embeds: [embedPresenca] });

    if (config?.channels?.logs) {
      guild.channels.fetch(config.channels.logs).then(ch => {
        if (ch) ch.send({ embeds: [embedPresenca] }).catch(() => {});
      }).catch(() => {});
    }
    return;
  }

  // --- /dkp ---
  if (commandName === 'dkp') {
    const targetUser = interaction.options.getUser('usuario') || interaction.user;
    const data = getUserDkp(targetUser.id);

    const embedDkp = new EmbedBuilder()
      .setTitle(`💎 Extrato de DKP ┃ ${targetUser.username}`)
      .setColor(Colors.Purple)
      .setThumbnail(targetUser.displayAvatarURL())
      .setTimestamp();

    if (!data || data.totalDkp === 0) {
      embedDkp.setDescription(
        `O jogador <@${targetUser.id}> ainda não possui pontos de DKP registrados.\n\n` +
        `• **Saldo Atual:** \`0 DKP\`\n` +
        `• **Eventos Participados:** \`0\`\n\n` +
        `*Participe das invasões de Geena no Auditório para pontuar!*`
      );
    } else {
      const lastDateTs = data.lastDate ? Math.floor(new Date(data.lastDate).getTime() / 1000) : null;
      embedDkp.setDescription(
        `Extrato de pontuação da Coalizão Vampir:\n\n` +
        `💰 **Saldo Total de DKP:** \`${data.totalDkp} DKP\`\n` +
        `⚔️ **Presenças Registradas:** \`${data.eventsAttended} raids\`\n` +
        `🎯 **Último Evento:** \`${data.lastEvent || 'N/A'}\` ${lastDateTs ? `(<t:${lastDateTs}:R>)` : ''}\n\n` +
        `*Os pontos de DKP são computados automaticamente nas calls do Auditório.*`
      );
    }

    return interaction.reply({ embeds: [embedDkp] });
  }

  // --- /dkp-ranking ---
  if (commandName === 'dkp-ranking') {
    const ranking = getDkpRanking(15);

    const embedRanking = new EmbedBuilder()
      .setTitle('🏆 RANKING GERAL DE DKP ┃ COALIZÃO VAMPIR')
      .setColor(Colors.DarkGold)
      .setFooter({ text: 'Atualizado em tempo real • Vampir Boss Tracker' })
      .setTimestamp();

    if (ranking.length === 0) {
      embedRanking.setDescription('Nenhum registro de DKP foi realizado ainda.');
      return interaction.reply({ embeds: [embedRanking] });
    }

    const medals = ['🥇', '🥈', '🥉'];
    const lines = ranking.map((entry, index) => {
      const rankBadge = index < 3 ? medals[index] : `**#${index + 1}**`;
      return `${rankBadge} <@${entry.userId}> ➔ **\`${entry.totalDkp} DKP\`** *(${entry.eventsAttended || 1} presenças)*`;
    });

    embedRanking.setDescription(
      'Abaixo estão os membros com maior participação nos Bosses e Raids da Coalizão:\n\n' +
      lines.join('\n')
    );

    return interaction.reply({ embeds: [embedRanking] });
  }

  // --- /overlay ---
  if (commandName === 'overlay') {
    const res = createAuthResponse(member);
    if (!res.success) {
      return interaction.reply({ content: res.message, ephemeral: true });
    }
    return interaction.reply({ embeds: res.embeds, components: res.components, flags: MessageFlags.Ephemeral });
  }

  // --- /painel-overlay ---
  if (commandName === 'painel-overlay') {
    if (!member.permissions.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({ content: '❌ Apenas Administradores podem usar este comando.', ephemeral: true });
    }
    await renderOverlayPanel(interaction.channel);
    return interaction.reply({ content: '✅ Painel do Overlay Tático enviado com sucesso neste canal!', ephemeral: true });
  }

  // --- /call ---
  if (commandName === 'call') {
    const perm = evaluateMemberPermissions(member);
    const guilda = interaction.options.getString('guilda');
    const boss = interaction.options.getInteger('boss');
    const mapa = interaction.options.getInteger('mapa');

    if (guilda === 'ALL') {
      if (!perm.canCallGeneral) {
        return interaction.reply({
          content: '❌ **Permissão Negada:** Apenas quem possui o cargo **Comandante de Guerra** pode disparar o ALL-IN para todas as guildas.',
          ephemeral: true
        });
      }
    } else {
      const isUserGuild = perm.userGuild && perm.userGuild.tag.toUpperCase() === guilda.toUpperCase();
      if (!perm.canCallGeneral && (!perm.canCallGuild || !isUserGuild)) {
        return interaction.reply({
          content: `❌ **Permissão Negada:** Você só pode enviar ordens para a sua própria guilda (${perm.userGuild ? `\`[${perm.userGuild.tag}]\`` : 'nenhuma'}). Para movimentar outras guildas é necessário o cargo **Comandante de Guerra**.`,
          ephemeral: true
        });
      }
    }

    const msg = executeCommandCall({
      guildTag: guilda,
      bossId: boss,
      mapId: mapa,
      author: member.displayName || interaction.user.username
    });

    return interaction.reply({ content: msg });
  }

  // --- /lockdown ---
  if (commandName === 'lockdown') {
    const isStaff = member.permissions.has(PermissionFlagsBits.Administrator) || (config?.roles?.staff && member.roles.cache.has(config.roles.staff));
    const isLider = memberHasLeaderRole(member, config);
    const isOficial = memberHasOfficerRole(member, config);
    const isCaller = config?.roles?.caller && member.roles.cache.has(config.roles.caller);

    if (!isStaff && !isLider && !isOficial && !isCaller) {
      return interaction.reply({
        content: '❌ **Permissão Negada:** Apenas a Staff, Líderes de Guild e Callers podem gerenciar o Modo Combate / Lockdown.',
        ephemeral: true
      });
    }

    const acao = interaction.options.getString('acao');
    const motivo = interaction.options.getString('motivo') || `Ação manual por ${member.displayName}`;

    await interaction.deferReply({ ephemeral: true });

    if (acao === 'status') {
      const status = getLockdownStatus(guild);
      const nextGeena = getNextGeenaEvent();

      const embedStatus = new EmbedBuilder()
        .setTitle('🛡️ Status do Modo Combate / OpSec')
        .setDescription(
          status.isActive
            ? `🔒 **STATUS ATUAL: ATIVADO (LOCKDOWN)**\nCanais comunitários estão **OCULTOS** para quem não tem tag de guild.`
            : `🔓 **STATUS ATUAL: DESATIVADO (ABERTO)**\nCanais comunitários estão visíveis para todos os membros.`
        )
        .addFields(
          { name: '⚔️ Próximo Boss Geena', value: `\`${nextGeena.name}\` (em ${nextGeena.minutesUntilSpawn} minutos)`, inline: false },
          { name: '🕹️ Modo de Ativação', value: status.isActive ? (status.triggeredBy === 'manual' ? '🔴 Manual (Só sai com comando manual)' : '🤖 Automático (Saída em massa)') : '*Desativado*', inline: true },
          { name: '👥 Membros em Call Agora', value: `\`${status.currentVoiceCount} jogadores\``, inline: true },
          { name: '🔥 Pico da Batalha', value: `\`${status.peakVoiceCount} jogadores\``, inline: true },
          { name: '⏱️ Início do Modo', value: status.startedAt ? `<t:${Math.floor(new Date(status.startedAt).getTime() / 1000)}:R>` : '*Nenhum*', inline: true }
        )
        .setColor(status.isActive ? Colors.Red : Colors.Green)
        .setFooter({ text: 'Automação de 15 minutos antes dos bosses + saída em massa da call ativa' });

      return interaction.editReply({ embeds: [embedStatus] });
    }

    if (acao === 'ativar') {
      const activated = await activateLockdown(guild, motivo, 'manual');
      if (!activated) {
        return interaction.editReply('⚠️ O Modo Combate / Lockdown já está ativado!');
      }
      return interaction.editReply(`🔒 **Modo Combate Ativado com sucesso!**\nTodos os canais comunitários foram ocultados para membros sem tag.\nMotivo: \`${motivo}\``);
    }

    if (acao === 'desativar') {
      const deactivated = await deactivateLockdown(guild, motivo);
      if (!deactivated) {
        return interaction.editReply('⚠️ O Modo Combate / Lockdown já está desativado!');
      }
      return interaction.editReply(`🔓 **Modo Combate Desativado com sucesso!**\nOs canais comunitários foram reabertos para toda a comunidade.\nMotivo: \`${motivo}\``);
    }
  }

  // --- /solicitar-ban ---
  if (commandName === 'solicitar-ban') {
    const isMasterAdmin = interaction.user.id === '273600843251712020' ||
      interaction.user.id === guild.ownerId ||
      interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    const isStaff = isMasterAdmin || (config?.roles?.staff && member.roles.cache.has(config.roles.staff));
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

    if (targetUser.id === '273600843251712020' || targetUser.id === guild.ownerId) {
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

    const isMasterAdmin = interaction.user.id === '273600843251712020' ||
      interaction.user.id === guild.ownerId ||
      interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    const isStaff = isMasterAdmin || (config?.roles?.staff && interaction.member.roles.cache.has(config.roles.staff));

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
      if (m.id === '273600843251712020' || m.id === guild.ownerId) continue;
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
}

module.exports = { handleCommand };
