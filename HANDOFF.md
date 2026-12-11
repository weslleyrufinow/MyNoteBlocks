# HANDOFF — MyNoteBlocks

*Atualizado em: 2026-12-11*

## O que foi feito e validado
- **v1.2.0 publicada na Chrome Web Store (`cibjgigfhjmoehmmmoiemhnjbjaledid`) e validada ao vivo no Chrome:**
  - **Sync Nativa (`chrome.storage.sync`):** chunking automático (> 7,5 KB), tombstones (`wn_deleted`) e leitura de cota real.
  - **Backup Automático em Pasta Local (`local-backup.js`):** File System Access API + `IndexedDB`, `mynoteblocks-latest.json` + retenção de 7 snapshots diários, reautorização em 1 clique.
  - **Google Drive (`drive.appdata`):** app **Em produção** no Google Auth Platform; escopo `drive.appdata` não exige verificação de escopo; login 1-clique + auto-sync validados ao vivo.
  - **GitHub Gist (Device Flow):** OAuth App oficial (`Ov23liHbFLZkadCetROi`) + autodescoberta de Gist existente (`webnotes_sync_backup.json`) validados ao vivo com `@weslleyrufinow`.
  - **UI Honesta (`popup.html`, `sidepanel.html`, `popup.js`):** exibe **`Backup Protegido`** quando há backup persistente ou **`Apenas no navegador`** quando só usa `chrome.storage.sync`.
  - **GitHub Pages:** `https://weslleyrufinow.github.io/MyNoteBlocks/` (com `favicon.png`) e raiz `https://weslleyrufinow.github.io/` no ar (HTTP 200).
  - **Testes:** `20/20` passando em 5 suítes (`node --test tests\*.test.js`).

## Armadilhas & Regras do Projeto
- **8 idiomas obrigatórios:** qualquer nova chave `data-i18n*` em HTML ou `t()` deve existir com 100% de paridade em `_locales/{en,pt_BR,es,fr,de,it,ja,zh_CN}/messages.json` (validado por `tests/i18n.test.js`).
- **Empacotamento (`publicar.ps1`):** se criar novo arquivo `.js`, adicionar na lista de lint (`node --check`) e no array `$runtimeFiles` do `publicar.ps1`.
- **Privacidade nos logs:** nunca gravar nem exportar conteúdo de notas, tokens OAuth, Gist IDs privados ou URLs visitadas pelo usuário em relatórios de diagnóstico.
- **Branding OAuth (observação):** continua com aviso de `github.io` no Google Auth Platform (não bloqueia o Google Drive em produção; afeta apenas o logotipo na tela de consentimento).

## Próxima Tarefa Exata (`v1.2.1` — Diagnóstico, Logs Persistentes & Suporte a Bugs)
1. **Ring Buffer de Logs Sanitizados (`sync-service.js` ou novo `logger.js`):**
   - Persistir os últimos ~30 eventos/erros relevantes em `chrome.storage.local` (chave `wn_diag_logs`, com timestamp ISO, módulo, nível e mensagem sanitizada — sem tokens, notas ou URLs).
   - Registrar falhas reais de `sync`, `drive`, `gist`, `local-backup`, `background.js` e `popup.js`.
2. **Painel de Diagnóstico & Versão na UI (`options.html`, `options.js`):**
   - Exibir a versão atual da extensão (`chrome.runtime.getManifest().version`) no cabeçalho/rodapé de `options.html`.
   - Adicionar botão **"📋 Copiar Diagnóstico (sem dados pessoais)"** gerando texto com: versão da extensão, idioma, User-Agent resumido, status das 4 camadas (`native`, `local_folder`, `gdrive`, `github`), uso de storage (`KB / 100 KB`) e últimos logs.
   - Adicionar botão/link **"🐛 Reportar Bug"** apontando para `https://github.com/weslleyrufinow/MyNoteBlocks/issues`.
3. **Traduções, Testes & Build:**
   - Atualizar todos os 8 arquivos `_locales/*/messages.json`.
   - Adicionar testes unitários para o ring buffer e sanitização de diagnóstico.
   - Incrementar `manifest.json` para `1.2.1` e validar com `node --test tests\*.test.js` + `publicar.ps1`.
