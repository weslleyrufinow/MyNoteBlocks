# 📌 MyNoteBlocks - Roadmap de Funcionalidades Futuras

Este documento registra as funcionalidades planejadas para as próximas versões do **MyNoteBlocks**.

---

## 1. ☁️ Sincronização Direta com o Google Drive
* **Objetivo:** Permitir que o usuário conecte sua própria conta Google sem intermediários e salve as notas diretamente no seu Google Drive (15 GB grátis).
* **Especificação Técnica:**
  - Utilizar a API nativa do Chromium `chrome.identity.getAuthToken({ interactive: true })`.
  - Escopo de autenticação recomendado: `https://www.googleapis.com/auth/drive.appdata` (pasta invisível segura e dedicada do aplicativo, que não bagunça os arquivos visíveis do Drive do usuário) ou pasta visível `MyNoteBlocks/`.
  - Sincronização bidirecional automática em formato `mynoteblocks_notes.json` ou arquivos `.md` individuais por domínio.
  - Alternativa de login com 1 clique usando a conta Google logada no navegador.

---

## 2. 🎨 Temas e Estilos Visuais de Folhas de Caderno
* **Objetivo:** Proporcionar uma experiência visual nostálgica e customizável para quem gosta da estética analógica e papelaria.
* **Estilos Planejados:**
  1. **Folha de Caderno Antigo (Vintage / Pergaminho)**:
     - Fundo com textura sépia/âmbar suave envelhecida.
     - Tipografia com estilo máquina de escrever clássica (*Courier New*, *Special Elite* ou serifa vintage).
     - Bordas suavemente gastas e sombras analógicas.
  2. **Caderno com Linhas (Pautado Escolar)**:
     - Fundo branco/marfim com linhas horizontais azuis pautadas (`repeating-linear-gradient`).
     - Linha de margem vertical vermelha suave à esquerda.
     - Tipografia simulando caligrafia suave ou mono limpa.
  3. **Bloco de Notas Padrão (Post-it Clássico / Clean)**:
     - Amarelo clássico estilo Post-it 3M com leve inclinação e dobra de canto, ou visual minimalista sem distrações (Notepad do Windows / TextEdit).
  - *Controle:* Seletor rápido de estilo na barra superior ou configurações para alternar com 1 clique.

---

## 3. 🪟 Pop-up Flutuante Fixado Fora do Navegador (Always-on-Top / Pip Window)
* **Objetivo:** Permitir que o bloco de notas fique flutuando na tela por cima de **qualquer aplicativo do computador** (Word, Excel, Bitrix, VS Code, jogos ou área de trabalho), e não apenas dentro do navegador.
* **Estratégias Técnicas no Navegador:**
  1. **Janela Popup Dedicada Desacoplada (`chrome.windows.create`)**:
     - Botão *"Desacoplar / Janela Flutuante"*.
     - Cria uma janela com `type: "popup"`, dimensões compactas (ex: 380x520) e sem barras de navegação do browser.
  2. **Document Picture-in-Picture API (Chrome 111+)**:
     - `window.documentPictureInPicture.requestWindow({ width: 380, height: 500 })`
     - Cria um painel verdadeiramente **Always-on-Top (Sempre no Topo)** nativo do sistema operacional, que fica sobreposto até mesmo fora do navegador!
  3. **Widget Companion Opcional (Electron / Tauri / Python)**:
     - Um mini utilitário leve de bandeja do Windows que lê o mesmo arquivo JSON de backup ou sincroniza com a extensão.

---
*Documento mantido sincronizado automaticamente com a pasta de backup.*
