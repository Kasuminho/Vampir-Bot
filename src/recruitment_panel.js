const { 
  EmbedBuilder, 
  ActionRowBuilder, 
  ButtonBuilder, 
  ButtonStyle, 
  Colors 
} = require('discord.js');
const { getGuilds, saveGuilds, getServerConfig, saveServerConfig, getApplications, saveApplications } = require('./data_manager');

function buildGuildEmbedAndRow(discordGuild, g, memberCount) {
  let embedColor = Colors.Purple;
  if (g.color) {
    try {
      const cleanHex = g.color.replace('#', '');
      const parsed = parseInt(cleanHex, 16);
      if (!isNaN(parsed)) embedColor = parsed;
    } catch {}
  }

  const isClosed = g.recruitmentStatus === 'closed';
  const statusVagas = isClosed
    ? '🔴 **Fechado / Closed**'
    : (g.vacancies !== undefined && g.vacancies !== null && String(g.vacancies).trim() !== ''
        ? `🟢 **Aberto / Open** (\`${g.vacancies} slots\`)`
        : '🟢 **Aberto / Open**');

  const guildEmbed = new EmbedBuilder()
    .setTitle(`[${g.tag}] ${g.name}`)
    .setDescription(g.description || 'Legião parceira oficial da Coalizão Blackout / Official Blackout Coalition Guild.')
    .setColor(embedColor)
    .addFields(
      { name: '👑 Liderança / Leadership', value: `<@${g.leaderId}>`, inline: true },
      { name: '👥 Membros / Members', value: `\`${memberCount}\``, inline: true },
      { name: '🏷️ Tag', value: `\`[${g.tag}]\``, inline: true },
      { name: '🚪 Vagas / Slots', value: statusVagas, inline: true }
    );

  if (g.recruitmentNotes && g.recruitmentNotes.trim().length > 0) {
    guildEmbed.addFields({
      name: '📌 Requisitos / Requirements',
      value: `*${g.recruitmentNotes}*`,
      inline: false
    });
  }

  if (g.officerIds && g.officerIds.length > 0) {
    guildEmbed.addFields({
      name: '🎖️ Staff / Officers',
      value: g.officerIds.map(id => `<@${id}>`).join(' • '),
      inline: false
    });
  }

  guildEmbed
    .setFooter({ text: `ID: ${g.id} • ${isClosed ? 'Recrutamento fechado (fila) / Closed (waitlist)' : 'Clique abaixo para aplicar / Click below to apply'}` })
    .setTimestamp();

  if (g.iconUrl && typeof g.iconUrl === 'string' && g.iconUrl.startsWith('http')) {
    try {
      guildEmbed.setThumbnail(g.iconUrl);
    } catch {}
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`apply_guild_${g.id}`)
      .setLabel(isClosed ? `⏳ Fila / Waitlist (${g.tag})` : `✉️ Aplicar / Apply (${g.tag})`)
      .setStyle(isClosed ? ButtonStyle.Secondary : ButtonStyle.Primary)
  );

  return { embed: guildEmbed, row };
}

async function renderRecruitmentPanel(discordGuild, targetChannel) {
  const registeredGuilds = getGuilds();
  const config = getServerConfig();

  // 1. Manter Header Fixo (apenas edita se já existir)
  const badgeUrl = 'https://img.shields.io/endpoint.png?url=https%3A%2F%2Fhealthchecks.io%2Fb%2F2%2F2add8f15-a9ce-4fcc-8bd2-98fd09186060.shields&style=for-the-badge';

  const headerEmbed = new EmbedBuilder()
    .setTitle('🩸 ─── COALIZÃO BLACKOUT ┃ RECRUTAMENTO / RECRUITMENT ─── 🩸')
    .setDescription(
      '🇧🇷 Bem-vindo ao centro oficial de recrutamento da **Coalizão Blackout**!\n' +
      '🇺🇸 Welcome to the official **Blackout Coalition** guild recruitment center!\n\n' +
      '### 🏰 Guilds / Legions:\n' +
      (registeredGuilds.length > 0
        ? registeredGuilds.map(g => `• ⚔️ **[${g.tag}] ${g.name}** — Liderança / Leader: <@${g.leaderId}>`).join('\n')
        : '*Nenhuma guilda cadastrada ainda / No guilds registered yet.*') +
      '\n\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' +
      '### 🇧🇷 Como Funciona a Candidatura:\n' +
      '1. Escolha a guilda abaixo e clique em **`✉️ Aplicar / Apply`**.\n' +
      '2. Preencha seu Nick in-game, Classe, Level e Horários.\n' +
      '3. O Líder e os Oficiais da guilda avaliam sua ficha e liberam seu acesso!\n' +
      '• *Fila de Espera (4h): se não houver resposta em 4 horas, outras guildas da Coalizão podem convidá-lo.*\n\n' +
      '### 🇺🇸 How to Apply:\n' +
      '1. Pick a guild below and click **`✉️ Aplicar / Apply`**.\n' +
      '2. Fill in your In-game Nick, Class, Level, and Playtimes.\n' +
      '3. The Guild Leader & Officers will review your application and unlock your Discord access!\n' +
      '• *Waitlist Rule (4h): if unanswered after 4 hours, other Coalition guilds may reach out to invite you.*\n\n' +
      '⚠️ *Apenas membros aprovados têm acesso ao Auditório, Estratégias e Salas Táticas / Only approved members can access War Channels & Voice.*'
    )
    .setImage(badgeUrl)
    .setColor(Colors.DarkRed)
    .setFooter({ text: 'Selecione sua guild abaixo / Select a guild below to apply' })
    .setTimestamp();

  let headerMsg = null;
  if (config?.channels?.headerMessageId) {
    headerMsg = await targetChannel.messages.fetch(config.channels.headerMessageId).catch(() => null);
  }

  if (headerMsg) {
    await headerMsg.edit({ embeds: [headerEmbed] }).catch(() => {});
  } else {
    headerMsg = await targetChannel.send({ embeds: [headerEmbed] }).catch(() => null);
    if (headerMsg && config?.channels) {
      config.channels.headerMessageId = headerMsg.id;
      saveServerConfig(config);
    }
  }

  // 2. Renderizar ou Editar cada card de guild individualmente
  let guildsChanged = false;
  await discordGuild.members.fetch().catch(() => {});

  for (const g of registeredGuilds) {
    let memberCount = 0;
    try {
      const role = await discordGuild.roles.fetch(g.roleId);
      if (role) memberCount = role.members.size;
    } catch {
      memberCount = 0;
    }

    const { embed, row } = buildGuildEmbedAndRow(discordGuild, g, memberCount);

    let cardMsg = null;
    if (g.recruitmentMessageId) {
      cardMsg = await targetChannel.messages.fetch(g.recruitmentMessageId).catch(() => null);
    }

    if (cardMsg) {
      // APENAS EDITA A MENSAGEM EXISTENTE (IN-PLACE)!
      await cardMsg.edit({ embeds: [embed], components: [row] }).catch(() => {});
    } else {
      // Se não existe a mensagem, envia uma vez e salva o ID
      cardMsg = await targetChannel.send({ embeds: [embed], components: [row] }).catch(() => null);
      if (cardMsg) {
        g.recruitmentMessageId = cardMsg.id;
        guildsChanged = true;
      }
    }
  }

  if (guildsChanged) {
    saveGuilds(registeredGuilds);
  }

  // 3. Limpeza automática de cards duplicados/órfãos (ex: guilds recriadas)
  try {
    const activeMessageIds = new Set([
      config?.channels?.headerMessageId,
      ...registeredGuilds.map(g => g.recruitmentMessageId).filter(Boolean)
    ]);
    const recentMessages = await targetChannel.messages.fetch({ limit: 50 }).catch(() => null);
    if (recentMessages) {
      for (const [msgId, msg] of recentMessages) {
        if (msg.author.id === discordGuild.client.user.id && !activeMessageIds.has(msgId)) {
          if (msg.embeds.some(e => e.footer?.text?.includes('ID do Clã:'))) {
            console.log(`[RECRUTAMENTO] Removendo card duplicado/órfão antigo: ${msgId}`);
            await msg.delete().catch(() => {});
          }
        }
      }
    }
  } catch (err) {
    console.warn('[RECRUTAMENTO] Aviso na limpeza de cards antigos:', err.message);
  }
}

async function updateSingleGuildCard(discordGuild, targetChannel, guildData) {
  let memberCount = 0;
  try {
    await discordGuild.members.fetch().catch(() => {});
    const role = await discordGuild.roles.fetch(guildData.roleId);
    if (role) memberCount = role.members.size;
  } catch {}

  const { embed, row } = buildGuildEmbedAndRow(discordGuild, guildData, memberCount);

  if (guildData.recruitmentMessageId) {
    try {
      const msg = await targetChannel.messages.fetch(guildData.recruitmentMessageId);
      if (msg) {
        await msg.edit({ embeds: [embed], components: [row] });
        return;
      }
    } catch {}
  }

  // Se a mensagem específica não foi encontrada, faz sincronização geral
  await renderRecruitmentPanel(discordGuild, targetChannel);
}

module.exports = { renderRecruitmentPanel, updateSingleGuildCard };
