const { Pool } = require('pg');
const { SCHEMA_SQL } = require('./schema');

// Configuração do Pool de Conexões exclusivamente via variáveis de ambiente (.env / icontainer.env)
function buildPoolConfig() {
  const required = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];
  const missing = required.filter(key => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`[DB] Variáveis de ambiente obrigatórias ausentes: ${missing.join(', ')}`);
  }

  return {
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    max: parseInt(process.env.DB_POOL_MAX || '10', 10),
    min: 1,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000
  };
}

let pool = null;
let isConnected = false;

function getPool() {
  if (!pool) {
    pool = new Pool(buildPoolConfig());

    pool.on('error', (err) => {
      console.error('[DB POOL] Erro inesperado em cliente ocioso do pool:', err.message);
    });

    pool.on('connect', () => {
      // Cliente conectado ao pool
    });
  }
  return pool;
}

/**
 * Executa uma query utilizando o pool de conexões
 */
async function query(text, params) {
  const p = getPool();
  const start = Date.now();
  try {
    const res = await p.query(text, params);
    const duration = Date.now() - start;
    if (duration > 1000) {
      console.warn(`[DB SLOW QUERY] ${duration}ms: ${text.slice(0, 80)}`);
    }
    return res;
  } catch (err) {
    console.error(`[DB ERROR] Falha na query (${text.slice(0, 80)}):`, err.message);
    throw err;
  }
}

/**
 * Inicializa a estrutura do banco e cria tabelas/índices
 */
async function initDatabase() {
  try {
    const dbHost = process.env.DB_HOST;
    const dbPort = process.env.DB_PORT || '5432';
    const dbName = process.env.DB_NAME;
    console.log(`[DB] Conectando ao PostgreSQL em ${dbHost}:${dbPort}/${dbName}...`);
    await query('SELECT NOW()');
    console.log('[DB] Conexão com PostgreSQL estabelecida com sucesso!');

    console.log('[DB] Aplicando schema e índices...');
    await query(SCHEMA_SQL);
    console.log('[DB] Tabelas e índices verificados e prontos!');
    isConnected = true;
    return true;
  } catch (err) {
    console.error('[DB] Erro ao inicializar banco de dados:', err.message);
    isConnected = false;
    return false;
  }
}

/**
 * Finaliza o pool de forma graciosa ao encerrar a aplicação
 */
async function closePool() {
  if (pool) {
    await pool.end();
    console.log('[DB] Pool de conexões do PostgreSQL encerrado.');
  }
}

module.exports = {
  getPool,
  query,
  initDatabase,
  closePool,
  isConnected: () => isConnected
};
