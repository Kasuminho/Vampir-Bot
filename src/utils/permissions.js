const { PermissionFlagsBits, Colors } = require('discord.js');

const DEFAULT_MASTER_ADMIN_IDS = ['273600843251712020'];

/**
 * Retorna a lista de IDs de Master Admins configurados via env (ou fallback padrão).
 */
function getMasterAdminIds() {
  const raw = process.env.MASTER_ADMIN_IDS;
  if (raw && raw.trim()) {
    return raw.split(',').map(id => id.trim()).filter(Boolean);
  }
  return DEFAULT_MASTER_ADMIN_IDS;
}

/**
 * Verifica se o usuário é Master Admin, dono do servidor ou possui Administrator.
 */
function isMasterAdmin(userId, member, guild) {
  if (!userId) return false;
  if (getMasterAdminIds().includes(userId)) return true;
  if (guild && guild.ownerId === userId) return true;
  if (member && member.permissions && member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  return false;
}

/**
 * Verifica se o membro pertence à Staff / Admin (Master Admin ou cargo Staff).
 */
function isStaffMember(member, guild, config) {
  const userId = member?.id || member?.user?.id;
  if (isMasterAdmin(userId, member, guild)) return true;
  if (config?.roles?.staff && member?.roles?.cache?.has(config.roles.staff)) return true;
  return false;
}

/**
 * Verifica se o membro possui qualquer cargo de Líder de Guild (base, Scarlet 2 ou Rust 2).
 */
function memberHasLeaderRole(member, config) {
  if (!member?.roles?.cache || !config?.roles) return false;
  const r = config.roles;
  return Boolean(
    (r.lider && member.roles.cache.has(r.lider)) ||
    (r.liderScarlet2 && member.roles.cache.has(r.liderScarlet2)) ||
    (r.liderRust2 && member.roles.cache.has(r.liderRust2))
  );
}

/**
 * Verifica se o membro possui qualquer cargo de Oficial de Guild (base, Scarlet 2 ou Rust 2).
 */
function memberHasOfficerRole(member, config) {
  if (!member?.roles?.cache || !config?.roles) return false;
  const r = config.roles;
  return Boolean(
    (r.oficial && member.roles.cache.has(r.oficial)) ||
    (r.oficialScarlet2 && member.roles.cache.has(r.oficialScarlet2)) ||
    (r.oficialRust2 && member.roles.cache.has(r.oficialRust2))
  );
}

/**
 * Verifica se o membro pode gerenciar uma guilda específica (Staff, Líder Principal ou Oficial da guilda).
 */
function canManageGuild(member, guild, targetGuild, config) {
  if (!member || !targetGuild) return false;
  if (isStaffMember(member, guild, config)) return true;
  const userId = member.id || member.user?.id;
  if (userId === targetGuild.leaderId) return true;
  if (Array.isArray(targetGuild.officerIds) && targetGuild.officerIds.includes(userId)) return true;
  return false;
}

/**
 * Converte string HEX (#RRGGBB ou RRGGBB) para inteiro RGB ou string HEX normalizada.
 */
function parseHexColor(colorStr, fallback = Colors.Purple) {
  if (!colorStr) return fallback;
  try {
    const cleanHex = String(colorStr).replace('#', '').trim();
    const parsed = parseInt(cleanHex, 16);
    return Number.isNaN(parsed) ? fallback : parsed;
  } catch {
    return fallback;
  }
}

/**
 * Normaliza uma cor hexadecimal para o formato '#RRGGBB'.
 */
function normalizeHexColorString(input, fallback = '#9B59B6') {
  if (!input) return fallback;
  let str = String(input).trim();
  if (str.startsWith('#')) str = str.slice(1);
  if (/^[0-9A-Fa-f]{6}$/.test(str)) {
    return `#${str.toUpperCase()}`;
  }
  return fallback;
}

module.exports = {
  getMasterAdminIds,
  isMasterAdmin,
  isStaffMember,
  memberHasLeaderRole,
  memberHasOfficerRole,
  canManageGuild,
  parseHexColor,
  normalizeHexColorString
};
