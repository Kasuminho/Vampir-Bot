const { Colors, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { getGuilds } = require('../../data_manager');
const { recordAttendance, getUserDkp, getDkpRanking } = require('../../dkp_manager');
const {
  submitAttendance,
  renderOrUpdatePresencePanel,
  getUserAttendanceSummary,
  extendGeenaWindow,
  renderOrUpdateCheckinBanner
} = require('../../attendance_manager');
const { memberHasLeaderRole, memberHasOfficerRole } = require('../../utils/permissions');
const { getAuditorioChannel } = require('./guildHelpers');

async function handleAttendanceCommand(interaction, { config, guild, member, commandName }) {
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

  return false;
}

module.exports = { handleAttendanceCommand };
