const { Colors, EmbedBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const {
  getBossData,
  saveBossData,
  parseTimeInput,
  renderOrUpdateBossPanel,
  getFixedScheduleStatus
} = require('../../boss_manager');
const { createAuthResponse, renderOverlayPanel, executeCommandCall, evaluateMemberPermissions } = require('../../services/overlayService');
const { activateLockdown, deactivateLockdown, getLockdownStatus, getNextGeenaEvent } = require('../../services/lockdownService');
const { memberHasLeaderRole, memberHasOfficerRole } = require('../../utils/permissions');

async function handleBossAndWarCommand(interaction, { config, guild, member, commandName }) {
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

  return false;
}

module.exports = { handleBossAndWarCommand };
