/**
 * Garante que a hierarquia de cargos no Discord fique sempre na ordem correta:
 * Staff -> Comandante -> Shout Caller -> Líderes -> Oficiais -> Guildas -> Player Validado
 * Assim, membros com cargo de Guild nunca ficam agrupados como "Player Validado".
 */
async function syncRoleHierarchy(guild, config, guildsList = []) {
  try {
    if (!guild || !config?.roles) return false;

    const roles = await guild.roles.fetch();
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    const botHighestPos = me?.roles?.highest?.position || 999;

    const r = config.roles;
    const validadoRole = r.validado ? roles.get(r.validado) : null;
    if (!validadoRole || validadoRole.position >= botHighestPos) return false;

    // Garante que [⚔️] Player Validado fique sempre na posição 1 (logo acima de @everyone),
    // mantendo todos os cargos de Guildas, Oficiais, Líderes e Staff acima dele.
    let changed = false;
    if (validadoRole.position !== 1) {
      await validadoRole.setPosition(1, { reason: 'Manter Player Validado abaixo de todas as Guildas' });
      changed = true;
    }

    // Garante também que cada cargo de guilda fique acima de Player Validado (posição >= 2)
    for (const g of guildsList) {
      if (!g.roleId) continue;
      const gRole = roles.get(g.roleId);
      if (gRole && gRole.position < botHighestPos && gRole.position <= 1) {
        await gRole.setPosition(2, { reason: `Manter cargo [${g.tag}] acima de Player Validado` }).catch(() => {});
        changed = true;
      }
    }

    if (changed) {
      console.log('[CARGOS] Hierarquia de cargos sincronizada (Guildas acima de Player Validado)!');
    }
    return changed;
  } catch (err) {
    console.warn('[CARGOS] Aviso ao sincronizar hierarquia de cargos:', err.message);
    return false;
  }
}

module.exports = { syncRoleHierarchy };
