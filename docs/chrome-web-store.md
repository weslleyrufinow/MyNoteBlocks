# Guia de Publicação na Chrome Web Store — MyNoteBlocks

Este guia resume o passo a passo exato para publicar o **MyNoteBlocks** como extensão oficial pública na Chrome Web Store com conexão **1-clique** no Google Drive.

---

## 1. Gerar o 1º pacote (rascunho) para obter o ID permanente
1. Execute `empacotar.bat` na raiz do projeto.
2. Ele criará `dist/MyNoteBlocks-v1.1.0.zip`.
3. Acesse o [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) (taxa única de US\$ 5 na 1ª vez).
4. Clique em **New Item**, envie o `.zip` e salve como rascunho.
5. Copie o **Item ID** gerado na URL/painel (32 caracteres, ex: `abcdefghijklmnop...`). Esse ID é permanente para sempre.

---

## 2. Configurar OAuth2 de Produção no Google Cloud Console
1. Acesse [console.cloud.google.com](https://console.cloud.google.com/) e crie/selecione um projeto.
2. Em **APIs e Serviços → Biblioteca**, ative a **Google Drive API**.
3. Em **Tela de permissão OAuth**:
   - Tipo: **Externo**.
   - Preencha o nome do app (`MyNoteBlocks`), e-mail de suporte e link da **Política de Privacidade** (`PRIVACY.md` hospedado no GitHub público ou GitHub Pages).
   - Adicione o escopo: `https://www.googleapis.com/auth/drive.appdata`.
   - Para uso público sem aviso de "app não verificado", clique em **Publicar aplicativo** e envie para verificação do Google (escope `drive.appdata` costuma exigir vídeo curto demonstrando o fluxo).
4. Em **Credenciais → Criar credenciais → ID do cliente OAuth**:
   - Tipo de aplicativo: **Extensão do Chrome** (*Chrome Extension*).
   - Cole o **Item ID** permanente da Chrome Web Store.
5. Copie o **Client ID** gerado (`xxxx.apps.googleusercontent.com`) e substitua no `manifest.json` dentro de `"oauth2": { "client_id": "..." }`.
6. Rode `empacotar.bat` novamente para gerar o `.zip` final com o `client_id` oficial!
   - A partir desse momento, na tela de Opções, o campo manual fica oculto no menu avançado e o botão **"Conectar com Google Drive"** funciona com **1 clique**.

---

## 3. Textos Prontos para a Ficha da Loja

### Descrição Curta (máx. 132 caracteres)
- **EN:** `Contextual Markdown notepad per website and page with free cloud sync (Browser Sync, Google Drive & GitHub Gist).`
- **PT-BR:** `Bloco de notas Markdown por site e página com sincronização gratuita em nuvem (Navegador, Google Drive e GitHub Gist).`

### Justificativas de Permissões (aba Privacy Practices)
- `storage`: Store user notes, scratchpad, and preferences locally and via browser sync.
- `tabs` / `activeTab`: Read the active tab URL and title only when the user opens the notepad or saves a context note, so notes stay linked to the right site/page.
- `contextMenus`: Provide a right-click menu option to append selected text to the current website's note.
- `sidePanel`: Allow pinning the notepad in the browser's native side panel.
- `identity`: Authenticate with the user's Google account when they explicitly enable Google Drive backup (`drive.appdata` only).
- Host permissions (`googleapis.com`, `oauth2.googleapis.com`, `api.github.com`): Communicate directly with Google Drive and GitHub Gist APIs for optional user-configured cloud backup.
