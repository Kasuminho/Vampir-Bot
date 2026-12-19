const { Colors, EmbedBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');
const {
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
} = require('../../data_manager');
const { renderRecruitmentPanel, updateSingleGuildCard } = require('../../recruitment_panel');
const { renderOrUpdateGuildPanel } = require('../../guild_panel');
const { renderOrUpdateTransferPanel } = require('../../transfer_panel');
const { syncRoleHierarchy } = require('../../services/roleHierarchyService');
const { broadcastGuildsUpdate } = require('../../services/overlayService');
const { isMasterAdmin, isStaffMember, normalizeHexColorString: parseHexColor } = require('../../utils/permissions');
const {
  getLeaderRoleIdForGuild,
  getOfficerRoleIdForGuild,
  getAuditorioChannel,
  getGuildLeadershipChannels
} = require('./guildHelpers');

async function handleGuildManagementCommand(interaction, { config, guild, member, commandName, refreshServerStats }) {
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

    const isMainLeader = interaction.user.id === targetGuild.leaderId;
    const isOfficer = targetGuild.officerIds && targetGuild.officerIds.includes(interaction.user.id);
    const isStaffGeneral = isStaffMember(interaction.member, guild, config);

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

    const masterAdmin = isMasterAdmin(interaction.user.id, interaction.member, guild);

    if (tagInput) {
      targetGuild = allGuilds.find(g => g.tag.toUpperCase() === tagInput.toUpperCase().trim());
      if (!targetGuild) {
        return interaction.editReply(`❌ Nenhuma guild encontrada com a tag **[${tagInput.toUpperCase()}]**.`);
      }
    } else {
      const userGuilds = findGuildsByLeaderId(interaction.user.id);
      if (masterAdmin && userGuilds.length !== 1) {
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
    const isStaffGeneral = isStaffMember(interaction.member, guild, config);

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
      const userLeadingGuilds = findGuildsByLeaderId(interaction.user.id);
      if (userLeadingGuilds.length === 1) {
        targetGuild = userLeadingGuilds[0];
      } else if (userLeadingGuilds.length > 1) {
        const tagsList = userLeadingGuilds.map(g => `\`${g.tag}\``).join(', ');
        return interaction.editReply(`⚠️ Você lidera/administra mais de uma guild (${tagsList}). Por favor, especifique o parâmetro \`tag\` da guild desejada.`);
      }
    }

    const isStaff = isStaffMember(interaction.member, guild, config);

    // Se ainda não encontrou guild e for Staff
    if (!targetGuild && isStaff) {
      return interaction.editReply('⚠️ Como Staff, por favor informe a `tag` da guild que deseja gerenciar os Shout Callers.');
    }

    if (!targetGuild) {
      return interaction.editReply('❌ Você não é Líder ou Oficial de nenhuma guild cadastrada.');
    }

    // 2. Validação de Líder ou Oficial da guilda (ou Staff)
    const isLeader = interaction.user.id === targetGuild.leaderId;
    const isOfficer = Array.isArray(targetGuild.officerIds) && targetGuild.officerIds.includes(interaction.user.id);
    if (!isLeader && !isOfficer && !isStaff) {
      return interaction.editReply(`❌ Permissão negada. Apenas o **Líder**, **Oficiais** de **[${targetGuild.tag}] ${targetGuild.name}** ou a Staff podem gerenciar Shout Callers.`);
    }

    targetGuild.callerIds = targetGuild.callerIds || [];

    // --- AÇÃO: LISTAR ---
    if (acao === 'listar') {
      const callersListText = targetGuild.callerIds.length > 0
        ? targetGuild.callerIds.map((id, idx) => `• **Caller ${idx + 1}:** <@${id}>`).join('\n')
        : '*Nenhum Shout Caller cadastrado ainda.*';

      const embedList = new EmbedBuilder()
        .setTitle(`📢 Shout Callers Oficiais — [${targetGuild.tag}] ${targetGuild.name}`)
        .setDescription(
          `Estes jogadores possuem autorização especial para puxar a call no Auditório e raids, **independente do cargo base**!\n\n` +
          `${callersListText}\n\n` +
          `*Total: ${targetGuild.callerIds.length} Shout Caller(s) ativo(s).*`
        )
        .setColor(0x00D2D3)
        .setFooter({ text: 'Coalizão Blackout • Gestão de Raid Callers' })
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
          `📋 **Shout Callers Ativos (${res.guild.callerIds.length}):**\n${updatedSlots}`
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
    const isStaff = isStaffMember(member, guild, config);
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

    const isStaff = isStaffMember(interaction.member, guild, config);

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
              if (isMasterAdmin(m.id, null, guild)) continue;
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
          if (leaderMember && !leaderMember.user.bot && !isMasterAdmin(leaderMember.id, null, guild)) {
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
            if (offMember && !offMember.user.bot && !isMasterAdmin(offMember.id, null, guild)) {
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

  return false;
}

module.exports = { handleGuildManagementCommand };
