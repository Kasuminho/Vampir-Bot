require('dotenv').config();
const {
  Client,
  GatewayIntentBits,
  ChannelType,
  PermissionFlagsBits,
  Colors,
  EmbedBuilder
} = require('discord.js');
const fs = require('fs');
const path = require('path');
const { initDatabase } = require('./database/db');
const configRepo = require('./database/config_repo');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages
  ]
});

client.once('ready', async () => {
  console.log(`[BOT] Conectado como ${client.user.tag}`);
  const guildId = process.env.GUILD_ID;
  const guild = await client.guilds.fetch(guildId);

  if (!guild) {
    console.error(`[ERRO] Servidor com ID ${guildId} não encontrado!`);
    process.exit(1);
  }

  console.log(`[SETUP] Iniciando faxina e estruturação do servidor: "${guild.name}" (${guild.id})...`);

  // 1. Limpeza de canais existentes
  const channels = await guild.channels.fetch();
  for (const [, ch] of channels) {
    if (ch) {
      try {
        console.log(`[LIMPEZA] Removendo canal antigo: ${ch.name}`);
        await ch.delete();
      } catch (err) {
        console.warn(`[AVISO] Não foi possível apagar ${ch.name}:`, err.message);
      }
    }
  }

  // 2. Criação dos Cargos Hierárquicos
  console.log('[CARGOS] Criando cargos da Coalizão Blackout...');

  const roles = await guild.roles.fetch();
  const getOrCreateRole = async (name, options) => {
    let r = roles.find(role => role.name === name);
    if (!r) {
      r = await guild.roles.create({ name, ...options });
      console.log(`[CARGOS] Criado: ${name}`);
    } else {
      console.log(`[CARGOS] Já existente: ${name}`);
    }
    return r;
  };

  const roleStaff = await getOrCreateRole('[🛡️] Staff / Admin', {
    color: Colors.Red,
    hoist: true,
    permissions: [PermissionFlagsBits.Administrator],
    reason: 'Cargo máximo de gestão do servidor'
  });

  const roleComandante = await getOrCreateRole('[⚔️] Comandante de Guerra', {
    color: Colors.DarkOrange,
    hoist: true,
    permissions: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
      PermissionFlagsBits.PrioritySpeaker,
      PermissionFlagsBits.MuteMembers,
      PermissionFlagsBits.MoveMembers
    ],
    reason: 'Comandante tático de Calls Gerais e Overlay'
  });

  const roleCaller = await getOrCreateRole('[📢] Shout Caller', {
    color: 0x00D2D3,
    hoist: false,
    permissions: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
      PermissionFlagsBits.PrioritySpeaker
    ],
    reason: 'Shout Caller autorizado a falar no Auditório'
  });

  const roleLider = await getOrCreateRole('[👑] Líder de Guild', {
    color: Colors.Gold,
    hoist: true,
    permissions: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.AttachFiles,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
      PermissionFlagsBits.ManageRoles
    ],
    reason: 'Cargo base de liderança de guild parceira'
  });

  const roleLiderScarlet2 = await getOrCreateRole('[👑] Líder [Scarlet 2]', {
    color: Colors.Gold,
    hoist: false,
    reason: 'Líder de Guild do servidor Scarlet 2'
  });

  const roleLiderRust2 = await getOrCreateRole('[👑] Líder [Rust 2]', {
    color: Colors.Gold,
    hoist: false,
    reason: 'Líder de Guild do servidor Rust 2'
  });

  const roleOficial = await getOrCreateRole('[🎖️] Oficial de Guild', {
    color: 0xE67E22,
    hoist: false,
    reason: 'Cargo base de oficial de guild parceira'
  });

  const roleOficialScarlet2 = await getOrCreateRole('[🎖️] Oficial [Scarlet 2]', {
    color: 0xE67E22,
    hoist: false,
    reason: 'Oficial de Guild do servidor Scarlet 2'
  });

  const roleOficialRust2 = await getOrCreateRole('[🎖️] Oficial [Rust 2]', {
    color: 0xE67E22,
    hoist: false,
    reason: 'Oficial de Guild do servidor Rust 2'
  });

  const roleValidado = await getOrCreateRole('[⚔️] Player Validado', {
    color: Colors.Blue,
    hoist: true,
    permissions: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.AddReactions,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
      PermissionFlagsBits.UseVAD
    ],
    reason: 'Player membro de guild validado'
  });

  // Atribuir cargo de Staff ao Dono do servidor
  try {
    const ownerMember = await guild.members.fetch(guild.ownerId);
    if (ownerMember) {
      await ownerMember.roles.add(roleStaff);
      console.log(`[CARGOS] Cargo Staff atribuído ao dono (${ownerMember.user.tag})`);
    }
  } catch (err) {
    console.warn('[AVISO] Não foi possível atribuir cargo ao dono:', err.message);
  }

  const everyoneRole = guild.roles.everyone;

  // 3. Estruturação de Categorias e Canais
  console.log('[CANAIS] Criando categorias e canais da Coalizão Blackout...');

  // --- Categoria 0: STATUS DA COALIZÃO ---
  const catStats = await guild.channels.create({
    name: '📊 │ STATUS DA COALIZÃO',
    type: ChannelType.GuildCategory,
    permissionOverwrites: [
      {
        id: everyoneRole.id,
        allow: [PermissionFlagsBits.ViewChannel],
        deny: [PermissionFlagsBits.Connect]
      }
    ]
  });

  const chStatMembros = await guild.channels.create({ name: '👥 Membros: 0', type: ChannelType.GuildVoice, parent: catStats.id });
  const chStatGuilds = await guild.channels.create({ name: '🏰 Guilds: 0', type: ChannelType.GuildVoice, parent: catStats.id });
  const chStatValidados = await guild.channels.create({ name: '⚔️ Validados: 0', type: ChannelType.GuildVoice, parent: catStats.id });
  const chStatBot = await guild.channels.create({ name: '🟢 Bot: Online', type: ChannelType.GuildVoice, parent: catStats.id });

  // --- Categoria 1: RECEPÇÃO & ENTRADA ---
  const catRecepcao = await guild.channels.create({
    name: '🚪 │ RECEPÇÃO & ENTRADA',
    type: ChannelType.GuildCategory,
    permissionOverwrites: [
      {
        id: everyoneRole.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
        deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.AddReactions]
      }
    ]
  });

  const chRegras = await guild.channels.create({
    name: '📌・regras-e-diretrizes',
    type: ChannelType.GuildText,
    parent: catRecepcao.id
  });

  const chRecrutamento = await guild.channels.create({
    name: '🏰・recrutamento-guilds',
    type: ChannelType.GuildText,
    parent: catRecepcao.id
  });

  // --- Categoria 2: COMUNIDADE GERAL ---
  const catComunidade = await guild.channels.create({
    name: '🌐 │ COMUNIDADE BLACKOUT',
    type: ChannelType.GuildCategory,
    permissionOverwrites: [
      {
        id: everyoneRole.id,
        deny: [PermissionFlagsBits.ViewChannel]
      },
      {
        id: roleValidado.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AddReactions,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.UseVAD
        ]
      }
    ]
  });

  const chAnuncios = await guild.channels.create({
    name: '📢・anuncios',
    type: ChannelType.GuildText,
    parent: catComunidade.id,
    permissionOverwrites: [
      { id: everyoneRole.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: roleValidado.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages] },
      { id: roleStaff.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }
    ]
  });

  const chBoss = await guild.channels.create({
    name: '🐉・boss-timers-e-alertas',
    type: ChannelType.GuildText,
    parent: catComunidade.id
  });

  const chEstrategias = await guild.channels.create({
    name: '🗺️・builds-e-estrategias',
    type: ChannelType.GuildText,
    parent: catComunidade.id
  });

  const chGeral = await guild.channels.create({
    name: '💬・chat-geral',
    type: ChannelType.GuildText,
    parent: catComunidade.id
  });

  const chGeralEn = await guild.channels.create({
    name: '🌎・general-chat-en',
    type: ChannelType.GuildText,
    parent: catComunidade.id
  });

  const chComercio = await guild.channels.create({
    name: '💰・comercio-e-mercado',
    type: ChannelType.GuildText,
    parent: catComunidade.id
  });

  const chTransferencia = await guild.channels.create({
    name: '🔄・transferencia-guild',
    type: ChannelType.GuildText,
    parent: catComunidade.id,
    permissionOverwrites: [
      { id: everyoneRole.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: roleValidado.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages] },
      { id: roleStaff.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }
    ]
  });

  const chVozLobby = await guild.channels.create({
    name: '🔊・Lobby Geral',
    type: ChannelType.GuildVoice,
    parent: catComunidade.id
  });

  const chVozAfk = await guild.channels.create({
    name: '💤・AFK / Ausente',
    type: ChannelType.GuildVoice,
    parent: catComunidade.id
  });

  await guild.setAFKChannel(chVozAfk.id).catch(() => {});

  // --- Categoria 3: FRENTE DE GUERRA GEENA ---
  const catGuerra = await guild.channels.create({
    name: '⚔️ │ FRENTE DE GUERRA GEENA',
    type: ChannelType.GuildCategory,
    permissionOverwrites: [
      { id: everyoneRole.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: roleValidado.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] }
    ]
  });

  const chAvisosGuerra = await guild.channels.create({
    name: '📣・avisos-lideranca',
    type: ChannelType.GuildText,
    parent: catGuerra.id,
    permissionOverwrites: [
      { id: everyoneRole.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: roleValidado.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages] },
      { id: roleStaff.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageMessages] },
      { id: roleLider.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      { id: roleLiderScarlet2.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      { id: roleLiderRust2.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      { id: roleOficial.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      { id: roleOficialScarlet2.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      { id: roleOficialRust2.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      { id: roleComandante.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }
    ]
  });

  const chAuditorio = await guild.channels.create({
    name: '🎙️・Auditório ┃ Boss Geena',
    type: ChannelType.GuildVoice,
    parent: catGuerra.id,
    permissionOverwrites: [
      {
        id: everyoneRole.id,
        deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak]
      },
      {
        id: roleValidado.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AddReactions
        ],
        deny: [PermissionFlagsBits.Speak]
      },
      {
        id: roleStaff.id,
        allow: [
          PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak,
          PermissionFlagsBits.UseVAD, PermissionFlagsBits.PrioritySpeaker, PermissionFlagsBits.MuteMembers,
          PermissionFlagsBits.DeafenMembers, PermissionFlagsBits.MoveMembers, PermissionFlagsBits.ManageChannels
        ]
      },
      {
        id: roleComandante.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD, PermissionFlagsBits.PrioritySpeaker]
      },
      {
        id: roleCaller.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD, PermissionFlagsBits.PrioritySpeaker]
      },
      {
        id: roleLider.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD, PermissionFlagsBits.PrioritySpeaker, PermissionFlagsBits.MuteMembers]
      },
      {
        id: roleLiderScarlet2.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD, PermissionFlagsBits.PrioritySpeaker, PermissionFlagsBits.MuteMembers]
      },
      {
        id: roleLiderRust2.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD, PermissionFlagsBits.PrioritySpeaker, PermissionFlagsBits.MuteMembers]
      },
      {
        id: roleOficial.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD, PermissionFlagsBits.PrioritySpeaker]
      },
      {
        id: roleOficialScarlet2.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD, PermissionFlagsBits.PrioritySpeaker]
      },
      {
        id: roleOficialRust2.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD, PermissionFlagsBits.PrioritySpeaker]
      }
    ]
  });

  // --- Categoria 4: CÚPULA DE LÍDERES ---
  const catLideres = await guild.channels.create({
    name: '👑 │ CÚPULA DE LÍDERES',
    type: ChannelType.GuildCategory,
    permissionOverwrites: [
      { id: everyoneRole.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: roleValidado.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: roleLider.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD]
      },
      {
        id: roleLiderScarlet2.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD]
      },
      {
        id: roleLiderRust2.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD]
      },
      {
        id: roleComandante.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseVAD]
      }
    ]
  });

  const chChatLideres = await guild.channels.create({ name: '💬・chat-liderancas', type: ChannelType.GuildText, parent: catLideres.id });
  const chChatLideresEn = await guild.channels.create({ name: '🌎・leaders-chat-en', type: ChannelType.GuildText, parent: catLideres.id });
  const chDiplomacia = await guild.channels.create({ name: '⚔️・diplomacia-e-pactos', type: ChannelType.GuildText, parent: catLideres.id });
  const chVozLideres = await guild.channels.create({ name: '🔊・Reunião de Líderes', type: ChannelType.GuildVoice, parent: catLideres.id });

  // --- Categoria 5: ADMINISTRAÇÃO & LOGS ---
  const catAdmin = await guild.channels.create({
    name: '⚙️ │ ADMINISTRAÇÃO & LOGS',
    type: ChannelType.GuildCategory,
    permissionOverwrites: [
      { id: everyoneRole.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: roleValidado.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: roleLider.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: roleStaff.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }
    ]
  });

  const chGestaoGuilds = await guild.channels.create({ name: '🛠️・gestao-guilds', type: ChannelType.GuildText, parent: catAdmin.id });
  const chLogs = await guild.channels.create({ name: '📊・logs-do-bot', type: ChannelType.GuildText, parent: catAdmin.id });

  // 4. Salvar Configuração no PostgreSQL e em Disco
  const configData = {
    guildId: guild.id,
    roles: {
      staff: roleStaff.id,
      comandante: roleComandante.id,
      caller: roleCaller.id,
      lider: roleLider.id,
      liderScarlet2: roleLiderScarlet2.id,
      liderRust2: roleLiderRust2.id,
      oficial: roleOficial.id,
      oficialScarlet2: roleOficialScarlet2.id,
      oficialRust2: roleOficialRust2.id,
      validado: roleValidado.id
    },
    categories: {
      recepcao: catRecepcao.id,
      comunidade: catComunidade.id,
      guerra: catGuerra.id,
      lideres: catLideres.id,
      admin: catAdmin.id
    },
    channels: {
      regras: chRegras.id,
      recrutamento: chRecrutamento.id,
      anuncios: chAnuncios.id,
      boss: chBoss.id,
      alertasBoss: chBoss.id,
      estrategias: chEstrategias.id,
      geral: chGeral.id,
      geralEn: chGeralEn.id,
      comercio: chComercio.id,
      transferencia: chTransferencia.id,
      vozLobby: chVozLobby.id,
      vozAfk: chVozAfk.id,
      anunciosLideranca: chAvisosGuerra.id,
      auditorio: chAuditorio.id,
      chatLideres: chChatLideres.id,
      chatLideresEn: chChatLideresEn.id,
      diplomacia: chDiplomacia.id,
      vozLideres: chVozLideres.id,
      gestaoGuilds: chGestaoGuilds.id,
      logs: chLogs.id
    },
    stats: {
      categoryId: catStats.id,
      membrosChannelId: chStatMembros.id,
      guildsChannelId: chStatGuilds.id,
      validadosChannelId: chStatValidados.id,
      botStatusChannelId: chStatBot.id
    }
  };

  // Salva no PostgreSQL
  const dbOk = await initDatabase();
  if (dbOk) {
    await configRepo.saveServerConfig(configData);
    console.log('[DB] server_config salvo no PostgreSQL com sucesso!');
  } else {
    console.warn('[DB] Aviso: não foi possível salvar server_config no PostgreSQL.');
  }

  // Backup em disco
  const dataDir = path.join(__dirname, '..', 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  fs.writeFileSync(path.join(dataDir, 'server_config.json'), JSON.stringify(configData, null, 2));

  // 5. Postar Mensagens Iniciais Estilizadas
  const embedRegras = new EmbedBuilder()
    .setTitle('🩸 BEM-VINDO À COALIZÃO BLACKOUT / WELCOME TO BLACKOUT')
    .setDescription(
      '🇧🇷 **PORTUGUÊS:**\n' +
      'Este é o servidor oficial da **Coalizão Blackout** (Scarlet 2 & Rust 2).\n' +
      '1. **Novos membros** só visualizam esta área de entrada.\n' +
      '2. Para liberar os canais gerais, War e Bosses, vá em <#' + chRecrutamento.id + '> e aplique para uma **Guild Parceira**.\n' +
      '• Respeite a aliança, proibido spy/vazamento de calls.\n\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' +
      '🇺🇸 **ENGLISH:**\n' +
      'Welcome to the official **Blackout Coalition** Discord (Scarlet 2 & Rust 2).\n' +
      '1. **New members** can only see this reception area.\n' +
      '2. To unlock general channels, War Voice & Bosses, go to <#' + chRecrutamento.id + '> and apply to a **Partner Guild**.\n' +
      '• Respect coalition rules, no spying or leaking internal calls.'
    )
    .setColor(Colors.DarkRed)
    .setFooter({ text: 'Coalizão Blackout • Zero-Trust Access' })
    .setTimestamp();

  await chRegras.send({ embeds: [embedRegras] });

  const embedRecrutamentoInfo = new EmbedBuilder()
    .setTitle('🏰 RECRUTAMENTO DE GUILDS & LEGIÕES')
    .setDescription(
      'Abaixo estão listadas todas as **Guilds Parceiras** autorizadas na Coalizão.\n\n' +
      '**Como funciona o processo de entrada:**\n' +
      '1. Escolha a guild que deseja ingressar e clique no botão **"✉️ Aplicar"**.\n' +
      '2. Preencha a sua ficha (Nick in-game, Classe e Horários).\n' +
      '3. Sua ficha será avaliada diretamente pela liderança da guild.\n' +
      '4. Assim que for aceito, seus cargos serão liberados automaticamente e o servidor inteiro será aberto para você!\n\n' +
      '*Aguarde as lideranças cadastrarem suas guilds abaixo ou chame um administrador.*'
    )
    .setColor(Colors.Purple)
    .setFooter({ text: 'Sistema de Inscrições Integrado' })
    .setTimestamp();

  await chRecrutamento.send({ embeds: [embedRecrutamentoInfo] });

  console.log('[SUCESSO] Servidor Blackout completamente estruturado e configurado!');
  process.exit(0);
});

client.login(process.env.DISCORD_TOKEN);
