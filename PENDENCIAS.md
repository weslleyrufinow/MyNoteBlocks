# 📋 Pendências e Roadmap Técnico - MyNoteBlocks

Documento de referência rápida para o desenvolvimento das próximas etapas do MyNoteBlocks:

1. **☁️ Sincronização Direta com Google Drive:**
   - Permissão `identity` no `manifest.json`.
   - `chrome.identity.getAuthToken` + Google Drive REST API (`appDataFolder`).
   - Botão de conectar/desconectar nas opções e indicador de status.

2. **🎨 Estilos Visuais de Folhas de Caderno:**
   - Caderno antigo / pergaminho sépia com tipografia retrô.
   - Caderno escolar pautado com linhas azuis e margem vermelha.
   - Bloco de notas clássico / Post-it amarelo.
   - Seletor rápido de folha no editor.

3. **🪟 Pop-up Flutuante Fora do Navegador (Always-on-Top):**
   - Implementação com `Document Picture-in-Picture API` (`window.documentPictureInPicture`).
   - Janela popup desacoplada (`chrome.windows.create`).

4. **🛡️ Regra de Backup:**
   - Manter sempre sincronizado com `extension/backup`.
