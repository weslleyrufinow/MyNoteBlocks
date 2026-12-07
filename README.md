# 📝 MyNoteBlocks - Bloco de Notas Contextual por Site com Sincronização em Nuvem Gratuita

Uma extensão moderna para **Google Chrome**, **Microsoft Edge**, **Brave**, **Opera** e **Arc** construída em **Manifest V3**.

Permite salvar anotações automáticas vinculadas a cada **domínio** ou **URL específica**, manter um **rascunho global** e pesquisar em todas as notas. Conta com **sincronização em nuvem gratuita multicamada** para que suas anotações estejam sempre salvas e recuperáveis mesmo em caso de perda ou troca de computador.

---

## ✨ Principais Recursos

- 🌐 **Suporte Multilíngue Automático (8 Idiomas)**: Português (BR), Inglês, Espanhol, Francês, Alemão, Italiano, Japonês e Chinês Simplificado — detecta o idioma do navegador automaticamente ou permite troca manual nas Opções.
- 🌐 **Anotações por Domínio**: Notas compartilhadas para todo o site (ex: credenciais de homologação, regras de uso, dicas de ferramentas como Bitrix, GitHub, Jira).
- 📄 **Anotações por Página (URL Exata)**: Notas exclusivas de um artigo, ticket específico ou documentação.
- 📝 **Rascunho Rápido (Scratchpad)**: Bloco de anotações soltas, ideias rápidas e to-do list independente de sites.
- 📚 **Biblioteca Central com Busca**: Pesquisa instantânea em tempo real em todas as notas, filtros por domínio e tags.
- ☁️ **Sincronização em Nuvem Gratuita Multi-camada**:
  1. **Nativa Google/Edge (`chrome.storage.sync`)**: Sincroniza automaticamente com seu perfil do navegador logado (zero configuração).
  2. **GitHub Gist Cloud (Opcional - À Prova de Falhas)**: Armazenamento em nuvem ilimitado e privado diretamente na sua conta GitHub via token de Gist pessoal.
  3. **Exportação/Importação JSON e Markdown**: Backup local com 1 clique para transferir ou abrir no Obsidian / Notion.
- 📌 **Suporte a Side Panel Nativo**: Use a extensão ancorada na barra lateral do navegador enquanto navega na internet sem fechar o editor (`Ctrl + Shift + Y`).
- 👁️ **Editor Markdown com Preview Interativo**: Checklists com caixas de seleção que podem ser marcadas/desmarcadas diretamente no preview!
- 🏷️ **Badge Contextual no Ícone**: O ícone da extensão mostra automaticamente o número de notas existentes para o site que você está visualizando no momento.

---

## 🚀 Como Instalar no Navegador (Passo a Passo)

Como a extensão foi criada diretamente para você, não é necessário pagar taxas nem esperar aprovação da loja:

1. Abra seu navegador Chromium (**Google Chrome**, **Edge**, **Brave**, etc.).
2. Na barra de endereços, digite:
   - No Chrome: `chrome://extensions`
   - No Edge: `edge://extensions`
   - No Brave: `brave://extensions`
3. No canto superior direito, ative a chave **"Modo do desenvolvedor"** (*Developer mode*).
4. Clique no botão **"Carregar sem compactação"** (*Load unpacked*).
5. Selecione a pasta raiz deste projeto (`MyNoteBlocks`).
6. Pronto! O ícone do **MyNoteBlocks** aparecerá na barra de ferramentas do seu navegador. Fixe-o na barra para facilitar o acesso.

---

## ☁️ Como Funciona a Sincronização em Nuvem (100% Grátis)

### 1. Sincronização Nativa com sua Conta do Navegador (Automática)
- A extensão usa a API `chrome.storage.sync`.
- Se você estiver conectado à sua conta Google no Chrome (ou conta Microsoft no Edge), todas as suas anotações são salvas na nuvem da sua conta.
- Se o seu computador queimar ou você formatar a máquina, basta logar no Chrome em outro computador com a mesma conta e suas notas serão sincronizadas de volta.

### 2. Sincronização Extra no GitHub Gist (Backup Infinito e Privado)
Para quem deseja redundância total ou possui centenas de anotações extensas:
1. Abra as **Configurações** da extensão (clique no ícone de engrenagem).
2. Obtenha um token pessoal gratuito no GitHub:
   - Acesse [github.com/settings/tokens](https://github.com/settings/tokens)
   - Clique em **Generate new token (classic)**
   - Dê um nome (ex: `WebNotes`) e marque **apenas** o escopo `gist`
   - Clique em **Generate token** e copie o código (`ghp_...`)
3. Cole o token no campo da extensão e marque a opção **"Sincronizar na nuvem automaticamente"**.
4. Clique em **"Salvar Token & Sincronizar Agora"**.
5. Um arquivo privado chamado `webnotes_sync_backup.json` será mantido atualizado na sua conta do GitHub gratuitamente para sempre.

---

## ⌨️ Atalhos do Teclado

| Atalho | Ação |
| :--- | :--- |
| `Ctrl + Shift + Y` (ou `Cmd + Shift + Y` no Mac) | Abrir o **Painel Lateral (Side Panel)** do MyNoteBlocks |
| `Botão Direito` em qualquer texto selecionado | Adicionar texto selecionado diretamente às notas do site |

---

## 🧪 Testes e Empacotamento (Chrome Web Store)
- **Rodar testes automatizados:** execute `testar.bat` (ou `node --test tests/*.test.js`).
- **Gerar pacote `.zip` para a Chrome Web Store:** execute `empacotar.bat` (gera o pacote limpo em `dist/`).
- **Guia de publicação e Política de Privacidade:** veja [docs/chrome-web-store.md](docs/chrome-web-store.md) e [PRIVACY.md](PRIVACY.md).

---

## 🔒 Privacidade e Segurança
- Seus dados pertencem **100% a você**.
- A extensão não possui servidores intermediários, não exibe anúncios e não coleta telemetria.
- Todas as requisições ocorrem exclusivamente entre o seu navegador e as APIs oficiais configuradas (Google Chrome Sync ou GitHub Gist).
