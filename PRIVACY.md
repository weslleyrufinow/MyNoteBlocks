# Privacy Policy / Política de Privacidade — MyNoteBlocks

*Last updated / Última atualização: 2026-12-07*

---

## English

**MyNoteBlocks** is a local-first browser extension designed to let you take contextual notes per website and page. Your privacy is fundamental to how the extension works.

### 1. Data Collection & Storage
- **No external servers operated by us:** MyNoteBlocks does not operate any backend server, analytics service, telemetry, or advertising tracker.
- **Local & Browser Sync Storage:** Your notes, scratchpad, and preferences are stored locally (`chrome.storage.local`) and, when signed in to your browser profile, synchronized natively via `chrome.storage.sync`.
- **Optional Google Drive Sync:** If you choose to connect your Google Drive account, MyNoteBlocks uses the Google Drive API (`https://www.googleapis.com/auth/drive.appdata` scope) solely to read and write a single backup file (`mynoteblocks_backup.json`) inside your private, hidden application data folder (`appDataFolder`). MyNoteBlocks cannot access any other files in your Google Drive.
- **Optional GitHub Gist Sync:** If you provide a GitHub Personal Access Token, MyNoteBlocks uses it solely to create/update a private Gist (`webnotes_sync_backup.json`) in your own GitHub account.

### 2. Permissions Justification
- `storage`: Save your notes, scratchpad, and preferences locally and via browser sync.
- `tabs` & `activeTab`: Read the current tab's URL and title exclusively to display and link notes to the active website/page.
- `contextMenus`: Allow saving selected text directly to the current site's note via the right-click menu.
- `sidePanel`: Display MyNoteBlocks in the browser's native side panel.
- `identity`: Authenticate with your Google account when you explicitly choose to connect Google Drive backup.

### 3. Data Sharing
We do **not** sell, rent, share, or transfer your data to any third party. All network requests go directly from your browser to official Google or GitHub APIs only when you enable those integrations.

### 4. Contact
For questions or data inquiries, please open an issue in the project's repository.

---

## Português (Brasil)

O **MyNoteBlocks** é uma extensão *local-first* para navegador criada para salvar anotações contextuais por site e página.

### 1. Coleta e Armazenamento de Dados
- **Sem servidores próprios:** O MyNoteBlocks não possui servidores intermediários, telemetria, analytics ou rastreadores.
- **Armazenamento Local e Sync do Navegador:** Suas notas, rascunho rápido e preferências ficam salvos localmente (`chrome.storage.local`) e, quando logado no perfil do navegador, sincronizam nativamente via `chrome.storage.sync`.
- **Google Drive Opcional:** Ao conectar sua conta Google, a extensão usa apenas o escopo restrito `drive.appdata` para ler e salvar o arquivo `mynoteblocks_backup.json` na pasta oculta exclusiva do aplicativo (`appDataFolder`), sem acesso a nenhum outro arquivo do seu Drive.
- **GitHub Gist Opcional:** Caso informe um token pessoal do GitHub, ele é usado exclusivamente para manter seu Gist privado `webnotes_sync_backup.json`.

### 2. Compartilhamento de Dados
Seus dados **nunca** são vendidos ou compartilhados com terceiros. Toda comunicação ocorre diretamente entre o seu navegador e as APIs oficiais do Google ou GitHub quando ativadas por você.
