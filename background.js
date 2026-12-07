/**
 * MyNoteBlocks - Background Service Worker (Manifest V3)
 * Monitora abas ativas para atualizar o badge contextual do ícone
 * e gerencia eventos do navegador (Side Panel, Atalhos, Mensagens).
 */

importScripts('sync-service.js');

const service = new WebNotesService();

// Inicializa o serviço no background worker
service.init().then(() => {
  console.log('[MyNoteBlocks] Background service worker iniciado com sucesso.');
});

// Atualiza o contador (Badge) no ícone para a aba atual
async function updateBadgeForTab(tabId, url) {
  if (!url || url.startsWith('chrome://') || url.startsWith('about:') || url.startsWith('chrome-extension://')) {
    chrome.action.setBadgeText({ tabId, text: '' });
    return;
  }

  try {
    const context = service.parseContext(url);
    if (!context.isValid) {
      chrome.action.setBadgeText({ tabId, text: '' });
      return;
    }

    const count = service.getNotesCountForDomain(context.hostname);
    if (count > 0) {
      chrome.action.setBadgeText({ tabId, text: String(count) });
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#3B82F6' }); // Azul moderno
      chrome.action.setBadgeTextColor ? chrome.action.setBadgeTextColor({ tabId, color: '#FFFFFF' }) : null;
    } else {
      chrome.action.setBadgeText({ tabId, text: '' });
    }
  } catch (err) {
    console.warn('[WebNotes] Erro ao calcular badge:', err);
  }
}

// Escuta troca de aba ativa
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (tab && tab.url) {
      updateBadgeForTab(tab.id, tab.url);
    }
  } catch (e) {}
});

// Escuta carregamento/mudança de URL na aba
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    updateBadgeForTab(tabId, tab.url);
  }
});

// Escuta mudanças no storage para atualizar cache e badges de abas abertas
chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName === 'sync') {
    await service.pullFromChromeSync({ pushMissing: false });
  } else if (areaName === 'local') {
    // Atualiza cache em memória sem disparar novo sync em loop
    const localNotes = await service.getAllFromLocalStorage();
    service.cache.clear();
    for (const note of localNotes) {
      service.cache.set(note.id, note);
    }
  }

  // Atualiza a aba atualmente ativa
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab && activeTab.url) {
    updateBadgeForTab(activeTab.id, activeTab.url);
  }
});

// Configurações ao instalar ou atualizar a extensão
chrome.runtime.onInstalled.addListener(() => {
  console.log('[MyNoteBlocks] Extensão instalada/atualizada.');

  // Configura Side Panel para Chrome 116+
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  }

  // Cria item no menu de contexto (botão direito) para salvar texto selecionado
  if (chrome.contextMenus) {
    const menuTitle = (chrome.i18n && chrome.i18n.getMessage('contextSaveSelection')) || '📝 Save selection to MyNoteBlocks';
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: 'mynoteblocks_save_selection',
        title: menuTitle,
        contexts: ['selection']
      });
    });
  }
});

// Escuta clique no menu de contexto
if (chrome.contextMenus) {
  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === 'mynoteblocks_save_selection' && info.selectionText && tab && tab.url) {
      const context = service.parseContext(tab.url, tab.title);
      if (!context.isValid) return;

      const savedFromLabel = (chrome.i18n && chrome.i18n.getMessage('contextSavedFrom')) || 'Saved from';
      const notesOfTitle = (chrome.i18n && chrome.i18n.getMessage('contextNotesOf', [context.hostname])) || `Notes for ${context.hostname}`;
      const existingNote = service.getNoteForContext('domain', context.domainKey);
      const appendText = `\n\n> "${info.selectionText}"\n*(${savedFromLabel} [${tab.title || context.hostname}](${tab.url}))*`;

      if (existingNote) {
        existingNote.content += appendText;
        await service.saveNote(existingNote);
      } else {
        await service.saveNote({
          type: 'domain',
          targetKey: context.domainKey,
          hostname: context.hostname,
          url: tab.url,
          title: notesOfTitle,
          content: `# ${context.hostname}${appendText}`,
          tags: ['web-clip']
        });
      }

      updateBadgeForTab(tab.id, tab.url);
    }
  });
}

// Escuta atalhos do teclado
if (chrome.commands) {
  chrome.commands.onCommand.addListener((command) => {
    if (command === 'open_side_panel') {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0] && chrome.sidePanel) {
          chrome.sidePanel.open({ windowId: tabs[0].windowId }).catch(() => {});
        }
      });
    }
  });
}

// Escuta mensagens internas entre popup / sidepanel / options
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'refresh_badge') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0] && tabs[0].url) {
        updateBadgeForTab(tabs[0].id, tabs[0].url);
      }
    });
    sendResponse({ ok: true });
  } else if (message.action === 'open_sidepanel') {
    if (chrome.sidePanel && sender.tab) {
      chrome.sidePanel.open({ tabId: sender.tab.id }).catch(() => {});
    }
    sendResponse({ ok: true });
  }
  return true;
});
