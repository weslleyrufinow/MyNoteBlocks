# Changelog - MyNoteBlocks

## [1.1.0] - 2026-12-07

### Corrigido
- **Sincronização Nativa (`chrome.storage.sync`)**:
  - Implementado fatiamento automático (*chunking*) para notas e rascunho rápido maiores que o limite de 8 KB por item do navegador.
  - Sincronização bidirecional completa (`pullFromChromeSync` + `forceChromeSync`): agora também restaura `wn_scratchpad` (com timestamp), configurações portáteis (`wn_config_sync`) e envia notas locais pendentes.
  - Adicionados *tombstones* (`wn_deleted`) para evitar que notas apagadas ressuscitem após sincronização.
  - Corrigido falso positivo `"Nuvem OK"` no popup: quando o `chrome.storage.sync` falha ou atinge o limite de 100 KB, a UI exibe aviso real (`Local (Sync cheio)` / `Salvo Local`).
  - Otimizado `chrome.storage.onChanged` no `background.js` para evitar loop de reinicialização ao gravar no `storage.local`.
- **Sincronização com Google Drive (`chrome.identity` + Drive API v3)**:
  - Adicionada seção `oauth2` com escopo `https://www.googleapis.com/auth/drive.appdata` no `manifest.json`.
  - Adicionado suporte híbrido a autenticação: `chrome.identity.getAuthToken` (Chrome com `manifest.oauth2`) e `chrome.identity.launchWebAuthFlow` com **Google OAuth Client ID** configurável nas Opções (funciona em Chrome, Edge, Brave e extensões locais sem compactação).
  - Implementada renovação automática silenciosa de token expirado (`401 Unauthorized` com retry automático) e limpeza de cache ao desconectar.
  - Corrigida busca na API do Drive para usar exclusivamente `spaces=appDataFolder` ordenado por `modifiedTime desc`.
  - Adicionados mutex anti-duplicação (`_gdriveSyncInFlight`) e *debounce* no auto-sync (incluindo `saveScratchpad` e pull inicial silencioso).

### Adicionado
- **Suporte Multilíngue Automático (8 idiomas)**: `_locales/{en,pt_BR,es,fr,de,it,ja,zh_CN}/messages.json` + `i18n.js` com detecção automática via `chrome.i18n` e seletor opcional de idioma nas Opções.
- **Pronto para Chrome Web Store**:
  - `manifest.json` atualizado para v1.1.0 com `default_locale: "en"` e tokens `__MSG_*__`.
  - UX 1-clique para Google Drive nas Opções (painel técnico de Client ID manual colapsado automaticamente quando o `manifest.json` possui `client_id` oficial).
  - Empacotamento 1-clique (`empacotar.bat` / `publicar.ps1`) gerando `.zip` limpo em `dist/`.
  - `PRIVACY.md`, `.gitignore` e `docs/chrome-web-store.md`.
- Suíte de testes automatizados em `tests/sync-service.test.js`, `tests/i18n.test.js` e script 1-clique `testar.bat`.
- Botão **"Sincronizar Navegador Agora"**, campo de **Google OAuth Client ID**, exibição da **URI de Redirecionamento** com cópia em 1 clique e guia rápido de configuração em `options.html`.
