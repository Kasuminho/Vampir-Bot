const { PermissionFlagsBits } = require('discord.js');

/**
 * Garante que a hierarquia e permissões de cargos no Discord fiquem sempre na ordem correta:
 * Staff -> Comandante -> Líderes -> Oficiais -> Shout Caller -> Guildas -> Player Validado
 * Assim:
 * 1) Membros com cargo de Guild nunca ficam agrupados como "Player Validado".
 * 2) Líderes e Oficiais possuem ManageRoles e ficam acima de Shout Caller para poder atribuir o cargo manualmente.
 */
async function syncRoleHierarchy(guild, config, guildsList = []) {
  try {
    if (!guild || !config?.roles) return false;

    const roles = await guild.roles.fetch();
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    const botHighestPos = me?.roles?.highest?.position || 999;

    const r = config.roles;
    const validadoRole = r.validado ? roles.get(r.validado) : null;
    let changed = false;

    // 1. Garante [⚔️] Player Validado sempre na posição 1 (logo acima de @everyone)
    if (validadoRole && validadoRole.position < botHighestPos && validadoRole.position !== 1) {
      await validadoRole.setPosition(1, { reason: 'Manter Player Validado abaixo de todas as Guildas' });
      changed = true;
    }

    // 2. Garante que cada cargo de guilda fique acima de Player Validado (posição >= 2)
    let maxGuildPos = 1;
    for (const g of guildsList) {
      if (!g.roleId) continue;
      const gRole = roles.get(g.roleId);
      if (gRole && gRole.position < botHighestPos) {
        if (gRole.position <= 1) {
          await gRole.setPosition(2, { reason: `Manter cargo [${g.tag}] acima de Player Validado` }).catch(() => {});
          changed = true;
        }
        if (gRole.position > maxGuildPos) maxGuildPos = gRole.position;
      }
    }

    // 3. Garante que Líderes e Oficiais tenham ManageRoles e fiquem ACIMA de Shout Caller
    const leadershipRoleIds = [
      r.lider, r.liderScarlet2, r.liderRust2,
      r.oficial, r.oficialScarlet2, r.oficialRust2
    ].filter(Boolean);

    let minLeadershipPos = Infinity;
    for (const lrId of leadershipRoleIds) {
      const lr = roles.get(lrId);
      if (!lr || lr.position >= botHighestPos) continue;
      if (!lr.permissions.has(PermissionFlagsBits.ManageRoles)) {
        await lr.setPermissions(lr.permissions.add(PermissionFlagsBits.ManageRoles), 'Permitir Líderes e Oficiais atribuir Shout Caller').catch(() => {});
        changed = true;
      }
      if (lr.position < minLeadershipPos) minLeadershipPos = lr.position;
    }

    const callerRole = r.caller ? roles.get(r.caller) : null;
    if (callerRole && callerRole.position < botHighestPos && minLeadershipPos !== Infinity) {
      // Posiciona Shout Caller logo abaixo dos Oficiais/Líderes e acima das Guildas
      if (callerRole.position >= minLeadershipPos || callerRole.position <= maxGuildPos) {
        const targetCallerPos = Math.max(maxGuildPos + 1, minLeadershipPos - 1);
        if (targetCallerPos < botHighestPos && callerRole.position !== targetCallerPos) {
          await callerRole.setPosition(targetCallerPos, { reason: 'Manter Shout Caller abaixo de Líderes e Oficiais' }).catch(() => {});
          changed = true;
        }
      }
    }

    if (changed) {
      console.log('[CARGOS] Hierarquia e permissões de cargos sincronizadas!');
    }
    return changed;
  } catch (err) {
    console.warn('[CARGOS] Aviso ao sincronizar hierarquia de cargos:', err.message);
    return false;
  }
}

module.exports = { syncRoleHierarchy };
