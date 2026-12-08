# HANDOFF — MyNoteBlocks

*Atualizado em: 2026-12-08*

## O que foi feito nesta sessão (v1.2.0)
- **Interface honesta e zero ambiguidade (`popup.html`, `sidepanel.html`, `popup.js`):**
  - Substituído o falso `"Nuvem OK"` por status real de proteção:
    - **`Apenas no navegador`** (amarelo, clicável para abrir Opções) quando apenas `chrome.storage.sync` está ativo.
    - **`Reautorizar Pasta`** (amarelo + banner 1-clique) quando a pasta local precisa de reautorização após reinício do navegador.
    - **`Backup Protegido`** (verde) quando há pelo menos um backup persistente ativo (Google Drive, GitHub ou Pasta Local).
  - Adicionado banner de boas-vindas/restauração quando `cache.size === 0` e não há backup persistente configurado.
- **Backup Automático em Pasta Local (`local-backup.js`, `options.html`, `options.js`):**
  - Seleção de pasta fixa via File System Access API + `IndexedDB` (`mynoteblocks-latest.json` + rotação automática dos últimos 7 snapshots diários `mynoteblocks-backup-YYYY-MM-DD.json`) e restauração em 1 clique.
- **Google Drive & GitHub Device Flow 1-Clique (`sync-service.js`, `manifest.json`):**
  - **Google Drive:** `autoGoogleDriveSync` é ativado automaticamente ao conectar; restaura notas e scratchpad do `appDataFolder` em instalação limpa.
  - **GitHub Device Flow:** criado OAuth App oficial (`GITHUB_OAUTH_CLIENT_ID = 'Ov23liHbFLZkadCetROi'`), fluxo `requestGitHubDeviceCode` / `pollGitHubDeviceToken` com botão *"Copiar Código e Abrir GitHub"*, e autodescoberta de Gist existente (`webnotes_sync_backup.json`) após reinstalação.
- **Favicon, i18n & Testes:**
  - Adicionado `docs/favicon.png` em `docs/index.html` e `docs/privacy.html`.
  - Atualizados os 8 idiomas em `_locales/*/messages.json`.
  - Adicionada suíte `tests/local-backup.test.js` e novos cenários em `tests/sync-service.test.js` (**20/20 testes passando** em 5 suítes).
  - `publicar.ps1` atualizado para incluir `local-backup.js`; pacote `dist/MyNoteBlocks-v1.2.0.zip` gerado e validado.

## Estado Atual
- **Repositório GitHub (`main`):** atualizado com a `v1.2.0` (incluindo `docs/favicon.png` no GitHub Pages).
- **Google Auth Platform (OAuth2):**
  - **Público-alvo:** **`Em produção`** (*Externo*).
  - **Acesso a dados (`drive.appdata`):** liberado em produção sem necessidade de verificação adicional.
  - **Branding:** em análise manual (2–3 dias úteis) após verificação do Search Console (`https://weslleyrufinow.github.io/MyNoteBlocks/`). Não bloqueia o funcionamento do Google Drive.
- **Chrome Web Store (`cibjgigfhjmoehmmmoiemhnjbjaledid`):**
  - `v1.1.0` publicada; pacote `dist/MyNoteBlocks-v1.2.0.zip` pronto para upload e envio para análise.

## Próximos Passos Exatos
1. Enviar `dist/MyNoteBlocks-v1.2.0.zip` na **Chrome Web Store** (`https://chrome.google.com/webstore/devconsole`) e conferir se o **Store icon (128×128)** na aba *Detalhes da loja* está com `icons/icon128.png`.
2. Após aprovação da `v1.2.0` na loja, validar o fluxo completo 1-clique na extensão instalada pela loja (**Google Drive**, **GitHub Device Flow** e **Pasta Local Automática**).
3. Acompanhar resposta da revisão de **Branding** no Google Auth Platform (2–3 dias úteis).
