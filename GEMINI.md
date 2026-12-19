# Diretrizes do Projeto — Blackout / Vampir Bot

## Arquitetura & Padrões
- **Persistência oficial:** PostgreSQL (`src/database/*_repo.js`) via `data_manager.js`. Nunca usar arquivos JSON locais como fonte primária em produção.
- **Zero IDs hardcoded:** Cargos, categorias e canais do Discord devem vir de `getServerConfig()` (PostgreSQL). Novos comandos/painéis nunca devem fixar IDs de servidor, canal ou usuário no código.
- **Permissões e utilitários centralizados:** Usar `src/utils/permissions.js` (`isMasterAdmin`, `isStaffMember`, `memberHasLeaderRole`, `memberHasOfficerRole`, `canManageGuild`, `parseHexColor`) em vez de duplicar checagens nos handlers.
- **Tamanho e modularidade:** Novos handlers devem ficar em módulos por domínio (`< 300` linhas).
- **Tratamento de erro:** Proibido `catch {}` vazio. Sempre registrar contexto mínimo (`console.warn('[MODULO]', err.message)`) e responder interações pendentes do Discord.
- **Idioma (UI):** Todo texto voltado a jogadores/lideranças (embeds, botões, modais, DMs) deve ser bilíngue (`🇧🇷 PT-BR / 🇺🇸 EN`).

## Ambiente, Segurança & Deploy
- **Segredos:** Tokens, secrets e credenciais de banco ficam exclusivamente em `.env` / `icontainer.env` na VPS. Nunca commitar credenciais ou fallbacks de senha no código.
- **VPS vs. Local:** O bot principal roda na VPS via Docker (`ghcr.io/kasuminho/vampir-bot:latest` + Watchtower) a partir de push na branch `master`. Nunca manter o bot rodando localmente em paralelo ao container da VPS com o mesmo `DISCORD_TOKEN`.
- **Painel de Rotações (`rotacoes_panel/`):** Roda exclusivamente local na porta `3002` (sem exposição por túnel/internet), pois não possui camada de autenticação.
- **Overlay (`overlayService.js`):** Porta `3000`, exposto opcionalmente via Cloudflare Tunnel (`vampir-tunnel`). Qualquer rota nova no Express deve validar JWT/permissão.
