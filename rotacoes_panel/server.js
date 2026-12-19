require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3002;
const DATA_FILE = path.join(__dirname, 'data', 'rotacoes.json');
const DISCORD_TOKEN = process.env.DISCORD_TOKEN;

async function resolveWarChannelId() {
  if (process.env.WAR_CHANNEL_ID) return process.env.WAR_CHANNEL_ID;
  try {
    const configRepo = require('../src/database/config_repo');
    const cfg = await configRepo.loadServerConfig();
    return cfg?.channels?.anunciosLideranca || cfg?.channels?.anuncios || null;
  } catch (err) {
    console.warn('[ROTACOES] Falha ao buscar WAR_CHANNEL_ID do PostgreSQL:', err.message);
    return null;
  }
}

app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function loadRotacoes() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      return [];
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('[ERRO] Falha ao carregar rotações:', err.message);
    return [];
  }
}

function saveRotacoes(list) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(list, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('[ERRO] Falha ao salvar rotações:', err.message);
    return false;
  }
}

// --- ROTAS DA API ---

// 1. Listar todas as rotações
app.get('/api/rotacoes', (req, res) => {
  const list = loadRotacoes();
  res.json(list);
});

// 2. Salvar / Atualizar rotação
app.post('/api/rotacoes', (req, res) => {
  const rotData = req.body;
  if (!rotData || !rotData.name || !rotData.map) {
    return res.status(400).json({ error: 'Nome e Mapa são obrigatórios.' });
  }

  const list = loadRotacoes();
  const existingIdx = list.findIndex(r => r.id === rotData.id);

  if (existingIdx !== -1) {
    list[existingIdx] = {
      ...list[existingIdx],
      ...rotData,
      updatedAt: new Date().toISOString()
    };
  } else {
    const newRot = {
      ...rotData,
      id: rotData.id || `rot_${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    list.unshift(newRot);
  }

  saveRotacoes(list);
  res.json({ success: true, rota: rotData });
});

// 3. Excluir rotação
app.delete('/api/rotacoes/:id', (req, res) => {
  const { id } = req.params;
  let list = loadRotacoes();
  const initialLen = list.length;
  list = list.filter(r => r.id !== id);

  if (list.length === initialLen) {
    return res.status(404).json({ error: 'Rotação não encontrada.' });
  }

  saveRotacoes(list);
  res.json({ success: true });
});

// 4. Disparar Rotação no Discord (📢・avisos-de-guerra)
app.post('/api/disparar', async (req, res) => {
  const {
    rotacaoName,
    mapName,
    imageBase64,
    mentionEveryone,
    rust1Route,
    rust2Route,
    allInRoute,
    observacao
  } = req.body;

  if (!imageBase64) {
    return res.status(400).json({ error: 'Imagem tática gerada é obrigatória.' });
  }

  if (!DISCORD_TOKEN) {
    return res.status(500).json({ error: 'DISCORD_TOKEN não encontrado no arquivo .env.' });
  }

  const warChannelId = await resolveWarChannelId();
  if (!warChannelId) {
    return res.status(500).json({ error: 'Canal de avisos de guerra (WAR_CHANNEL_ID ou server_config) não configurado.' });
  }

  try {
    // Converte base64 para buffer
    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');

    const payloadJson = {
      content: mentionEveryone ? '📢 @everyone ⚔️ **CONVOCAÇÃO DE GUERRA ┃ ROTAÇÃO DEFINIDA!**' : '⚔️ **CONVOCAÇÃO DE GUERRA ┃ ROTAÇÃO DEFINIDA!**',
      embeds: [
        {
          title: `🗺️ ROTAÇÃO DE GUERRA ┃ ${rotacaoName || 'Estratégia Geena'}`,
          description:
            `A liderança da Coalizão Blackout definiu a rotação tática de bosses para esta janela!\n` +
            `Confira o mapa visual anexado com os traçados das rotas de cada servidor.\n\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
            `🔵 **FLANCO SCARLET 2:**\n\`${req.body.scarlet2Route || rust1Route || 'Conforme alinhamento'}\`\n\n` +
            `🟡 **FLANCO RUST 2:**\n\`${rust2Route || 'Conforme alinhamento'}\`\n\n` +
            (allInRoute ? `⭐ **ALL-IN / CONVERGÊNCIA:**\n\`${allInRoute}\`\n\n` : '') +
            (observacao ? `📝 **Instrução Tática:**\n*${observacao}*\n\n` : '') +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
            `💡 *Atenção máxima às calls dos Comandantes e Shout Callers no Auditório!*`,
          color: 0x992d22, // Dark Red
          image: {
            url: 'attachment://mapa_rotacao.png'
          },
          footer: {
            text: `Coalizão Blackout • Mapa: ${mapName || 'Geena'} • Rotação Oficial`
          },
          timestamp: new Date().toISOString()
        }
      ]
    };

    const formData = new FormData();
    formData.append('payload_json', JSON.stringify(payloadJson));
    formData.append('files[0]', new Blob([buffer], { type: 'image/png' }), 'mapa_rotacao.png');

    const discordRes = await fetch(`https://discord.com/api/v10/channels/${warChannelId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${DISCORD_TOKEN}`
      },
      body: formData
    });

    if (!discordRes.ok) {
      const errorText = await discordRes.text();
      console.error('[DISCORD API ERRO]', discordRes.status, errorText);
      return res.status(discordRes.status).json({
        error: `Erro ao enviar para o Discord: ${discordRes.status} ${discordRes.statusText}`,
        details: errorText
      });
    }

    const discordData = await discordRes.json();
    console.log(`[DISPARO SUCESSO] Rotação "${rotacaoName}" enviada para o canal ${warChannelId} (Msg ID: ${discordData.id})`);

    res.json({
      success: true,
      messageId: discordData.id,
      channelId: WAR_CHANNEL_ID
    });
  } catch (err) {
    console.error('[ERRO DISPARO]', err);
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`🛡️ PAINEL DE ROTAÇÕES DE GUILDA ONLINE NA PORTA ${PORT}!`);
  console.log(`🔗 Acesse pelo navegador: http://localhost:${PORT}`);
  console.log(`📢 Canal de Disparo: ${WAR_CHANNEL_ID}`);
  console.log(`======================================================\n`);
});
