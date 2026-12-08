/**
 * WebNotes Sync - Controller de Interface (Popup & Side Panel)
 * Comunicação reativa com o WebNotesService e manipulação do DOM.
 */

const service = new WebNotesService();

// Estado atual da interface
const state = {
  currentTab: 'domain', // 'domain', 'page', 'scratchpad', 'library'
  context: null,
  activeTabInfo: null,
  activeNotes: {
    domain: null,
    page: null
  },
  saveTimeouts: {},
  previewModes: {
    domain: false,
    page: false,
    scratchpad: false
  }
};

// Elementos do DOM
const dom = {
  siteFavicon: document.getElementById('site-favicon'),
  siteHostname: document.getElementById('site-hostname'),
  syncDot: document.getElementById('sync-dot'),
  syncText: document.getElementById('sync-text'),
  syncStatusBtn: document.getElementById('sync-status-btn'),
  restoreBanner: document.getElementById('restore-banner'),
  restoreBannerText: document.getElementById('restore-banner-text'),
  btnRestoreBannerAction: document.getElementById('btn-restore-banner-action'),
  btnDismissRestoreBanner: document.getElementById('btn-dismiss-restore-banner'),
  btnOpenFloat: document.getElementById('btn-open-float'),
  btnOpenSidepanel: document.getElementById('btn-open-sidepanel'),
  btnToggleTheme: document.getElementById('btn-toggle-theme'),
  btnOpenOptions: document.getElementById('btn-open-options'),
  btnRefreshContext: document.getElementById('btn-refresh-context'),
  paperSelects: document.querySelectorAll('.paper-select'),
  tabButtons: document.querySelectorAll('.tab-btn'),
  tabPanes: document.querySelectorAll('.tab-pane'),
  editorDomain: document.getElementById('editor-domain'),
  previewDomain: document.getElementById('preview-domain'),
  editorPage: document.getElementById('editor-page'),
  previewPage: document.getElementById('preview-page'),
  editorScratchpad: document.getElementById('editor-scratchpad'),
  previewScratchpad: document.getElementById('preview-scratchpad'),
  btnClearScratchpad: document.getElementById('btn-clear-scratchpad'),
  librarySearch: document.getElementById('library-search'),
  libraryFilter: document.getElementById('library-filter'),
  notesList: document.getElementById('notes-list'),
  footerNotesCount: document.getElementById('footer-notes-count'),
  footerStorageInfo: document.getElementById('footer-storage-info'),
  footerExportBtn: document.getElementById('footer-export-btn'),
  footerOptionsLink: document.getElementById('footer-options-link'),
  toast: document.getElementById('toast')
};

// ==========================================
// INICIALIZAÇÃO
// ==========================================

document.addEventListener('DOMContentLoaded', async () => {
  await service.init();
  if (typeof MyNoteBlocksI18n !== 'undefined') {
    await MyNoteBlocksI18n.init(service.getConfig().language || 'auto');
    MyNoteBlocksI18n.applyToDocument();
  }
  applyTheme(service.getConfig().theme);
  applyPaperStyle(service.getConfig().paperStyle || 'standard');
  await loadActiveBrowserTab();
  setupEventListeners();
  await updateProtectionUI();
  updateFooterInfo();
});

// Detecta a aba ativa do navegador
async function loadActiveBrowserTab() {
  if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query) {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) {
        state.activeTabInfo = tab;
        state.context = service.parseContext(tab.url, tab.title);
      }
    } catch (e) {
      console.warn('Erro ao obter aba ativa:', e);
    }
  }

  // Fallback caso não seja possível ler aba (ex: dev sandbox)
  if (!state.context) {
    state.context = {
      isValid: true,
      hostname: 'google.com',
      cleanUrl: 'https://google.com',
      fullUrl: 'https://google.com',
      domainKey: 'domain:google.com',
      pageKey: 'page:https://google.com',
      pageTitle: 'Google',
      faviconUrl: 'icons/icon16.png'
    };
  }

  updateHeaderUI();
  await loadNotesForCurrentContext();
}

// Atualiza o topo com o site atual
function updateHeaderUI() {
  if (dom.siteHostname) {
    dom.siteHostname.textContent = state.context.hostname;
    dom.siteHostname.title = state.context.pageTitle || state.context.hostname;
  }

  if (dom.siteFavicon && state.context.faviconUrl) {
    dom.siteFavicon.src = state.context.faviconUrl;
    dom.siteFavicon.onerror = () => {
      dom.siteFavicon.src = 'icons/icon16.png';
    };
  }
}

// Carrega as notas correspondentes aos campos de texto
async function loadNotesForCurrentContext() {
  // 1. Nota do Domínio
  const domainNote = service.getNoteForContext('domain', state.context.domainKey);
  state.activeNotes.domain = domainNote;
  if (dom.editorDomain) {
    dom.editorDomain.value = domainNote ? domainNote.content : '';
  }

  // 2. Nota da Página
  const pageNote = service.getNoteForContext('page', state.context.pageKey);
  state.activeNotes.page = pageNote;
  if (dom.editorPage) {
    dom.editorPage.value = pageNote ? pageNote.content : '';
  }

  // 3. Rascunho Geral
  if (dom.editorScratchpad) {
    dom.editorScratchpad.value = service.getScratchpad();
  }

  // Atualiza previews se ativos
  renderPreviews();
  updateFooterInfo();
}

// ==========================================
// SALVAMENTO AUTOMÁTICO COM DEBOUNCE
// ==========================================

function triggerAutoSave(type) {
  setSyncStatus('saving', t('syncSaving', [], 'Salvando...'));

  if (state.saveTimeouts[type]) {
    clearTimeout(state.saveTimeouts[type]);
  }

  state.saveTimeouts[type] = setTimeout(async () => {
    await performSave(type);
  }, 600);
}

async function performSave(type) {
  try {
    if (type === 'domain') {
      const content = dom.editorDomain.value.trim();
      let note = state.activeNotes.domain;

      if (!content) {
        if (note && note.id) {
          await service.deleteNote(note.id);
          state.activeNotes.domain = null;
        }
      } else {
        if (!note) {
          note = {
            type: 'domain',
            targetKey: state.context.domainKey,
            hostname: state.context.hostname,
            url: state.context.cleanUrl,
            title: `Notas de ${state.context.hostname}`,
            tags: [state.context.hostname]
          };
        }
        note.content = dom.editorDomain.value;
        const saved = await service.saveNote(note);
        state.activeNotes.domain = saved;
      }
    } else if (type === 'page') {
      const content = dom.editorPage.value.trim();
      let note = state.activeNotes.page;

      if (!content) {
        if (note && note.id) {
          await service.deleteNote(note.id);
          state.activeNotes.page = null;
        }
      } else {
        if (!note) {
          note = {
            type: 'page',
            targetKey: state.context.pageKey,
            hostname: state.context.hostname,
            url: state.context.cleanUrl,
            title: state.context.pageTitle || state.context.cleanUrl,
            tags: [state.context.hostname, 'página']
          };
        }
        note.content = dom.editorPage.value;
        const saved = await service.saveNote(note);
        state.activeNotes.page = saved;
      }
    } else if (type === 'scratchpad') {
      await service.saveScratchpad(dom.editorScratchpad.value);
    }

    const nativeStatus = service.lastSyncStatus && service.lastSyncStatus.native;
    if (nativeStatus && !nativeStatus.ok) {
      setSyncStatus('warning', nativeStatus.quotaExceeded ? t('syncLocalFull', [], 'Local (Sync cheio)') : t('syncSavedLocal', [], 'Salvo Local'));
    } else {
      await updateProtectionUI();
    }
    updateFooterInfo();

    // Notifica background para atualizar badges
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ action: 'refresh_badge' }).catch(() => {});
    }
  } catch (err) {
    console.error('Erro ao salvar nota:', err);
    setSyncStatus('error', t('syncError', [], 'Erro ao salvar'));
  }
}

function setSyncStatus(status, text) {
  if (!dom.syncDot || !dom.syncText) return;
  dom.syncText.textContent = text;
  dom.syncDot.className = 'sync-dot';

  if (status === 'saving') {
    dom.syncDot.classList.add('saving');
  } else if (status === 'warning') {
    dom.syncDot.classList.add('warning');
  } else if (status === 'error') {
    dom.syncDot.classList.add('error');
  }
}

async function updateProtectionUI() {
  const protection = service.getBackupProtectionStatus();
  let localNeedsReauth = false;

  if (service.config.localBackupEnabled && typeof LocalFolderBackup !== 'undefined') {
    const localStatus = await LocalFolderBackup.getStatus();
    if (localStatus.configured && localStatus.permission !== 'granted') {
      localNeedsReauth = true;
    }
  }

  if (localNeedsReauth) {
    setSyncStatus('warning', t('syncReauthFolder', [], 'Reautorizar Pasta'));
    if (dom.restoreBanner && dom.restoreBannerText && dom.btnRestoreBannerAction) {
      dom.restoreBannerText.textContent = t('reauthBannerText', [], 'Clique para reautorizar a pasta de backup automático.');
      dom.btnRestoreBannerAction.textContent = t('btnReauthLocalFolder', [], '🔓 Reautorizar Pasta');
      dom.restoreBanner.dataset.mode = 'reauth';
      dom.restoreBanner.style.display = 'flex';
    }
  } else if (protection.isProtected) {
    setSyncStatus('synced', t('syncProtected', [], 'Backup Protegido'));
    if (dom.restoreBanner) dom.restoreBanner.style.display = 'none';
  } else if (protection.nativeQuotaExceeded) {
    setSyncStatus('warning', t('syncLocalFull', [], 'Local (Sync cheio)'));
  } else {
    setSyncStatus('warning', t('syncBrowserOnly', [], 'Apenas no navegador'));
    if (dom.restoreBanner && !sessionStorage.getItem('mnb_banner_dismissed')) {
      if (service.cache.size === 0) {
        dom.restoreBannerText.textContent = t('restoreBannerText', [], 'Já usava o MyNoteBlocks? Restaure suas notas ou ative o backup automático.');
        dom.btnRestoreBannerAction.textContent = t('btnRestoreBannerAction', [], 'Restaurar / Proteger');
        dom.restoreBanner.dataset.mode = 'options';
        dom.restoreBanner.style.display = 'flex';
      }
    }
  }

  if (dom.footerStorageInfo) {
    dom.footerStorageInfo.textContent = protection.isProtected
      ? t('footerProtected', [], 'Backup Automático Ativo')
      : t('footerBrowserOnly', [], 'Sync apenas navegador');
  }
}

// ==========================================
// RENDERIZADOR DE MARKDOWN LEVE
// ==========================================

function parseMarkdown(mdText, contextKey = '') {
  if (!mdText) return '<p style="color:var(--text-muted);font-style:italic;">Nenhuma anotação ainda. Digite algo ou desative a visualização para editar.</p>';

  let html = mdText
    // Sanitização básica
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Bloco de código
  html = html.replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>');

  // Código inline
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Headings
  html = html.replace(/^### (.*$)/gim, '<h3>$1</h3>');
  html = html.replace(/^## (.*$)/gim, '<h2>$1</h2>');
  html = html.replace(/^# (.*$)/gim, '<h1>$1</h1>');

  // Negrito e Itálico
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  html = html.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  // Citações (Blockquotes)
  html = html.replace(/^&gt; (.*$)/gim, '<blockquote>$1</blockquote>');

  // Checklists interativas: - [ ] ou - [x]
  let checkIndex = 0;
  html = html.replace(/^- \[([ xX])\] (.*$)/gim, (match, checked, text) => {
    const isChecked = checked.toLowerCase() === 'x';
    const id = `chk_${contextKey}_${checkIndex++}`;
    return `<div class="task-item"><input type="checkbox" id="${id}" data-text="${encodeURIComponent(text)}" ${isChecked ? 'checked' : ''}><label for="${id}">${text}</label></div>`;
  });

  // Links: [texto](url)
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  // Linhas e quebras
  html = html.replace(/\n\n/g, '<br><br>');

  return html;
}

function renderPreviews() {
  if (state.previewModes.domain && dom.previewDomain) {
    dom.previewDomain.innerHTML = parseMarkdown(dom.editorDomain.value, 'domain');
    setupCheckboxListeners(dom.previewDomain, dom.editorDomain, 'domain');
  }
  if (state.previewModes.page && dom.previewPage) {
    dom.previewPage.innerHTML = parseMarkdown(dom.editorPage.value, 'page');
    setupCheckboxListeners(dom.previewPage, dom.editorPage, 'page');
  }
  if (state.previewModes.scratchpad && dom.previewScratchpad) {
    dom.previewScratchpad.innerHTML = parseMarkdown(dom.editorScratchpad.value, 'scratchpad');
    setupCheckboxListeners(dom.previewScratchpad, dom.editorScratchpad, 'scratchpad');
  }
}

// Permite marcar/desmarcar tarefas diretamente no modo Preview!
function setupCheckboxListeners(container, editor, type) {
  const checkboxes = container.querySelectorAll('input[type="checkbox"]');
  checkboxes.forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const isChecked = e.target.checked;
      const text = decodeURIComponent(e.target.dataset.text);
      const oldStr = isChecked ? `- [ ] ${text}` : `- [x] ${text}`;
      const newStr = isChecked ? `- [x] ${text}` : `- [ ] ${text}`;

      editor.value = editor.value.replace(oldStr, newStr);
      triggerAutoSave(type);
    });
  });
}

function togglePreview(targetName) {
  state.previewModes[targetName] = !state.previewModes[targetName];
  const isPreview = state.previewModes[targetName];

  const editor = document.getElementById(`editor-${targetName}`);
  const preview = document.getElementById(`preview-${targetName}`);
  const btn = document.querySelector(`.toggle-preview-btn[data-target="${targetName}"]`);

  if (isPreview) {
    editor.style.display = 'none';
    preview.style.display = 'block';
    if (btn) {
      btn.classList.add('active');
      btn.innerHTML = t('btnEdit', [], '✏️ Editar');
    }
    renderPreviews();
  } else {
    editor.style.display = 'block';
    preview.style.display = 'none';
    if (btn) {
      btn.classList.remove('active');
      btn.innerHTML = t('btnPreview', [], '👁️ Visualizar');
    }
    editor.focus();
  }
}

// ==========================================
// BARRA DE FERRAMENTAS DO EDITOR
// ==========================================

function handleToolbarAction(action, targetName) {
  const textarea = document.getElementById(`editor-${targetName}`);
  if (!textarea) return;

  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selectedText = textarea.value.substring(start, end);
  let replacement = '';
  let cursorOffset = 0;

  switch (action) {
    case 'bold':
      replacement = `**${selectedText || 'texto'}**`;
      cursorOffset = selectedText ? replacement.length : 2;
      break;
    case 'italic':
      replacement = `*${selectedText || 'texto'}*`;
      cursorOffset = selectedText ? replacement.length : 1;
      break;
    case 'heading':
      replacement = `\n## ${selectedText || 'Título'}\n`;
      cursorOffset = replacement.length;
      break;
    case 'list':
      replacement = `\n- ${selectedText || 'Item'}`;
      cursorOffset = replacement.length;
      break;
    case 'task':
      replacement = `\n- [ ] ${selectedText || 'Nova tarefa'}`;
      cursorOffset = replacement.length;
      break;
    case 'code':
      if (selectedText.includes('\n')) {
        replacement = `\n\`\`\`\n${selectedText || 'código'}\n\`\`\`\n`;
      } else {
        replacement = `\`${selectedText || 'código'}\``;
      }
      cursorOffset = replacement.length;
      break;
    case 'link':
      replacement = `[${selectedText || 'Link'}](https://)`;
      cursorOffset = replacement.length - 1;
      break;
    case 'copy':
      navigator.clipboard.writeText(textarea.value).then(() => {
        showToast(t('toastCopied', [], '📋 Copiado para a área de transferência!'));
      });
      return;
    default:
      return;
  }

  textarea.setRangeText(replacement, start, end, 'end');
  textarea.focus();
  triggerAutoSave(targetName);
}

// ==========================================
// BIBLIOTECA (TODAS AS NOTAS)
// ==========================================

function renderNotesList() {
  if (!dom.notesList) return;

  const query = dom.librarySearch ? dom.librarySearch.value : '';
  const filterType = dom.libraryFilter ? dom.libraryFilter.value : 'all';

  const notes = service.getAllNotes({ query, type: filterType });

  if (notes.length === 0) {
    dom.notesList.innerHTML = `
      <div style="text-align:center;padding:35px 15px;color:var(--text-muted);">
        <div style="font-size:28px;margin-bottom:8px;">🔍</div>
        <p style="font-weight:500;">${escapeHtml(t('emptyLibraryTitle', [], 'Nenhuma anotação encontrada.'))}</p>
        <p style="font-size:11.5px;margin-top:4px;">${escapeHtml(t('emptyLibraryHint', [], 'Navegue em qualquer site e digite suas anotações para vê-las aqui.'))}</p>
      </div>
    `;
    return;
  }

  dom.notesList.innerHTML = notes
    .map((note) => {
      const dateStr = formatRelativeDate(note.updatedAt || note.createdAt);
      const isDomain = note.type === 'domain';
      const badgeIcon = isDomain ? '🌐' : '📄';
      const typeLabel = isDomain ? t('badgeDomain', [], 'Domínio') : t('badgePage', [], 'Página');

      return `
      <div class="note-card" data-id="${note.id}" data-hostname="${note.hostname || ''}" data-url="${note.url || ''}">
        <div class="note-card-header">
          <span class="note-card-domain">
            ${badgeIcon} ${note.hostname || 'Global'} (${typeLabel})
          </span>
          <span class="note-card-time">${dateStr}</span>
        </div>
        <div style="font-weight:600;font-size:12.5px;margin-bottom:2px;color:var(--text-primary);">
          ${escapeHtml(note.title || t('untitledNote', [], 'Sem título'))}
        </div>
        <div class="note-card-preview">${escapeHtml(note.content || '')}</div>
        <div class="note-card-actions">
          <button class="btn btn-secondary btn-card-open" data-id="${note.id}" style="padding:3px 8px;font-size:11px;">
            ${escapeHtml(t('btnOpenNote', [], 'Abrir'))}
          </button>
          <button class="btn btn-danger btn-card-del" data-id="${note.id}" style="padding:3px 8px;font-size:11px;" title="${escapeHtml(t('btnDeleteNoteTitle', [], 'Excluir nota'))}">
            🗑️
          </button>
        </div>
      </div>
    `;
    })
    .join('');

  // Listeners dos botões dos cards
  dom.notesList.querySelectorAll('.btn-card-open').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openNoteFromCard(btn.dataset.id);
    });
  });

  dom.notesList.querySelectorAll('.btn-card-del').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      if (confirm(t('confirmDeleteNote', [], 'Deseja realmente excluir esta anotação?'))) {
        await service.deleteNote(id);
        renderNotesList();
        await loadNotesForCurrentContext();
        showToast(t('toastNoteDeleted', [], 'Nota excluída!'));
      }
    });
  });

  dom.notesList.querySelectorAll('.note-card').forEach((card) => {
    card.addEventListener('click', () => {
      openNoteFromCard(card.dataset.id);
    });
  });
}

function openNoteFromCard(noteId) {
  const note = service.cache.get(noteId);
  if (!note) return;

  if (note.type === 'domain') {
    switchTab('domain');
    if (dom.editorDomain) {
      dom.editorDomain.value = note.content;
      state.activeNotes.domain = note;
    }
  } else if (note.type === 'page') {
    switchTab('page');
    if (dom.editorPage) {
      dom.editorPage.value = note.content;
      state.activeNotes.page = note;
    }
  }

  if (note.hostname && dom.siteHostname) {
    dom.siteHostname.textContent = note.hostname;
  }
}

// ==========================================
// CONTROLE DE NAVEGAÇÃO DE ABAS
// ==========================================

function switchTab(tabName) {
  state.currentTab = tabName;

  dom.tabButtons.forEach((btn) => {
    if (btn.dataset.tab === tabName) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  dom.tabPanes.forEach((pane) => {
    if (pane.id === `pane-${tabName}`) {
      pane.classList.add('active');
    } else {
      pane.classList.remove('active');
    }
  });

  if (tabName === 'library') {
    renderNotesList();
  }
}

// ==========================================
// ==========================================
// GERENCIADOR DE TEMA & ESTILO DE PAPEL
// ==========================================

function applyTheme(theme) {
  let effectiveTheme = theme;
  if (!theme || theme === 'auto') {
    effectiveTheme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }

  document.documentElement.setAttribute('data-theme', effectiveTheme);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'light' ? 'dark' : 'light';
  applyTheme(next);
  service.saveConfig({ theme: next });
  showToast(next === 'light' ? t('toastThemeLight', [], 'Tema Claro ativado') : t('toastThemeDark', [], 'Tema Escuro ativado'));
}

function applyPaperStyle(style) {
  const validStyles = ['standard', 'vintage', 'lined', 'sticky'];
  const targetStyle = validStyles.includes(style) ? style : 'standard';

  document.documentElement.setAttribute('data-paper', targetStyle);

  if (dom.paperSelects) {
    dom.paperSelects.forEach((sel) => {
      sel.value = targetStyle;
    });
  }
}

async function setPaperStyle(newStyle) {
  applyPaperStyle(newStyle);
  await service.saveConfig({ paperStyle: newStyle });

  const names = {
    standard: t('paperStandard', [], 'Bloco Padrão'),
    vintage: t('paperVintage', [], 'Caderno Antigo'),
    lined: t('paperLined', [], 'Pautado Escolar'),
    sticky: t('paperSticky', [], 'Post-it Amarelo')
  };
  showToast(t('toastStyleChanged', [names[newStyle] || newStyle], `Estilo: ${names[newStyle] || newStyle}`));
}

// ==========================================
// JANELA FLUTUANTE FORA DO NAVEGADOR (ALWAYS-ON-TOP)
// ==========================================

async function openFloatingWindow() {
  // 1. Tenta usar Document Picture-in-Picture API (Chrome 111+ com Always-on-Top nativo do SO)
  if ('documentPictureInPicture' in window && window.documentPictureInPicture.requestWindow) {
    try {
      const pipWindow = await window.documentPictureInPicture.requestWindow({
        width: 380,
        height: 540
      });

      // Copia estilos CSS para a janela PiP
      [...document.styleSheets].forEach((styleSheet) => {
        try {
          const cssRules = [...styleSheet.cssRules].map((rule) => rule.cssText).join('');
          const style = pipWindow.document.createElement('style');
          style.textContent = cssRules;
          pipWindow.document.head.appendChild(style);
        } catch (e) {
          const link = pipWindow.document.createElement('link');
          link.rel = 'stylesheet';
          link.type = styleSheet.type;
          link.media = styleSheet.media;
          link.href = styleSheet.href;
          pipWindow.document.head.appendChild(link);
        }
      });

      // Transfere o atributo de tema e papel
      pipWindow.document.documentElement.setAttribute('data-theme', document.documentElement.getAttribute('data-theme') || 'dark');
      pipWindow.document.documentElement.setAttribute('data-paper', document.documentElement.getAttribute('data-paper') || 'standard');
      pipWindow.document.title = t('floatWindowTitle', [], 'MyNoteBlocks - Janela Flutuante');

      // Move a raiz dos nós ou clona
      const clone = document.body.cloneNode(true);
      pipWindow.document.body.className = document.body.className;
      pipWindow.document.body.style.width = '100%';
      pipWindow.document.body.style.height = '100vh';
      pipWindow.document.body.style.maxHeight = '100vh';
      pipWindow.document.body.replaceWith(clone);

      // Re-injeta scripts na janela PiP
      const scriptI18n = pipWindow.document.createElement('script');
      scriptI18n.src = 'i18n.js';
      const scriptSync = pipWindow.document.createElement('script');
      scriptSync.src = 'sync-service.js';
      const scriptPopup = pipWindow.document.createElement('script');
      scriptPopup.src = 'popup.js';
      pipWindow.document.body.appendChild(scriptI18n);
      pipWindow.document.body.appendChild(scriptSync);
      pipWindow.document.body.appendChild(scriptPopup);

      showToast(t('toastFloatOpened', [], '🪟 Bloco flutuante ativado (Always-on-Top)!'));
      return;
    } catch (pipErr) {
      console.warn('Falha no Document PiP, usando fallback de janela desacoplada:', pipErr);
    }
  }

  // 2. Fallback: Desacopla em popup independente via chrome.windows.create
  if (typeof chrome !== 'undefined' && chrome.windows && chrome.windows.create) {
    chrome.windows.create({
      url: chrome.runtime.getURL('popup.html'),
      type: 'popup',
      width: 400,
      height: 560,
      focused: true
    }, () => {
      window.close(); // Fecha o popup original acoplado
    });
  } else {
    window.open('popup.html', '_blank', 'width=400,height=560');
  }
}

// ==========================================
// EVENT LISTENERS GERAIS
// ==========================================

function setupEventListeners() {
  // Troca de abas
  dom.tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Digitação com auto-save
  if (dom.editorDomain) {
    dom.editorDomain.addEventListener('input', () => triggerAutoSave('domain'));
  }
  if (dom.editorPage) {
    dom.editorPage.addEventListener('input', () => triggerAutoSave('page'));
  }
  if (dom.editorScratchpad) {
    dom.editorScratchpad.addEventListener('input', () => triggerAutoSave('scratchpad'));
  }

  // Ações da barra de ferramentas
  document.querySelectorAll('.tool-btn[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      handleToolbarAction(action, state.currentTab);
    });
  });

  // Botões de alternância de preview Markdown
  document.querySelectorAll('.toggle-preview-btn').forEach((btn) => {
    btn.addEventListener('click', () => togglePreview(btn.dataset.target));
  });

  // Limpar rascunho
  if (dom.btnClearScratchpad) {
    dom.btnClearScratchpad.addEventListener('click', async () => {
      if (confirm(t('confirmClearScratchpad', [], 'Tem certeza que deseja limpar o rascunho?'))) {
        dom.editorScratchpad.value = '';
        await service.saveScratchpad('');
        showToast(t('toastScratchpadCleared', [], 'Rascunho limpo!'));
      }
    });
  }

  // Pesquisa na biblioteca
  if (dom.librarySearch) {
    dom.librarySearch.addEventListener('input', () => renderNotesList());
  }
  if (dom.libraryFilter) {
    dom.libraryFilter.addEventListener('change', () => renderNotesList());
  }

  // Botões do cabeçalho
  if (dom.btnToggleTheme) {
    dom.btnToggleTheme.addEventListener('click', toggleTheme);
  }

  if (dom.btnOpenOptions) {
    dom.btnOpenOptions.addEventListener('click', openOptionsPage);
  }

  if (dom.footerOptionsLink) {
    dom.footerOptionsLink.addEventListener('click', openOptionsPage);
  }

  if (dom.syncStatusBtn) {
    dom.syncStatusBtn.addEventListener('click', openOptionsPage);
  }

  if (dom.btnRestoreBannerAction) {
    dom.btnRestoreBannerAction.addEventListener('click', async () => {
      if (dom.restoreBanner && dom.restoreBanner.dataset.mode === 'reauth' && typeof LocalFolderBackup !== 'undefined') {
        try {
          const res = await LocalFolderBackup.writeBackup(service.exportAsJSON(), { requestPermission: true });
          if (res.ok) {
            await service.saveConfig({ lastLocalBackupTime: res.timestamp });
            showToast(t('toastFolderReauthorized', [], '🔓 Pasta de backup reautorizada!'));
            await updateProtectionUI();
            return;
          }
        } catch (e) {}
      }
      openOptionsPage();
    });
  }

  if (dom.btnDismissRestoreBanner) {
    dom.btnDismissRestoreBanner.addEventListener('click', () => {
      if (dom.restoreBanner) dom.restoreBanner.style.display = 'none';
      try {
        sessionStorage.setItem('mnb_banner_dismissed', '1');
      } catch (e) {}
    });
  }

  if (dom.btnRefreshContext) {
    dom.btnRefreshContext.addEventListener('click', async () => {
      await loadActiveBrowserTab();
      showToast(t('toastTabUpdated', [], 'Aba atualizada!'));
    });
  }

  if (dom.btnOpenSidepanel) {
    dom.btnOpenSidepanel.addEventListener('click', () => {
      if (typeof chrome !== 'undefined' && chrome.sidePanel && chrome.sidePanel.open) {
        chrome.windows.getCurrent((w) => {
          chrome.sidePanel.open({ windowId: w.id }).then(() => {
            window.close(); // Fecha o popup para usar o side panel
          }).catch((err) => {
            console.warn('Sidepanel open error:', err);
            openOptionsPage();
          });
        });
      } else {
        showToast(t('toastSidePanelShortcut', [], 'Use o atalho Ctrl+Shift+Y para o Side Panel'));
      }
    });
  }

  // Janela Flutuante (Always-on-Top / Pip)
  if (dom.btnOpenFloat) {
    dom.btnOpenFloat.addEventListener('click', openFloatingWindow);
  }

  // Seletor de estilo de folha
  if (dom.paperSelects) {
    dom.paperSelects.forEach((sel) => {
      sel.addEventListener('change', (e) => {
        setPaperStyle(e.target.value);
      });
    });
  }

  // Exportar backup rápido JSON
  if (dom.footerExportBtn) {
    dom.footerExportBtn.addEventListener('click', () => {
      const json = service.exportAsJSON();
      downloadFile(json, `webnotes_backup_${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
      showToast(t('toastBackupExported', [], '💾 Backup JSON exportado!'));
    });
  }
}

function openOptionsPage() {
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.openOptionsPage) {
    chrome.runtime.openOptionsPage();
  } else {
    window.open('options.html', '_blank');
  }
}

function updateFooterInfo() {
  const count = service.cache.size;
  if (dom.footerNotesCount) {
    dom.footerNotesCount.textContent = count === 1
      ? t('footerNotesSingular', [count], '1 nota salva')
      : t('footerNotesPlural', [count], `${count} notas salvas`);
  }
}

function showToast(msg) {
  if (!dom.toast) return;
  dom.toast.textContent = msg;
  dom.toast.classList.add('show');
  setTimeout(() => dom.toast.classList.remove('show'), 2400);
}

function downloadFile(content, fileName, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatRelativeDate(timestamp) {
  if (!timestamp) return 'Hoje';
  const diff = Date.now() - timestamp;
  const min = 60 * 1000;
  const hr = 60 * min;
  const day = 24 * hr;

  if (diff < min) return 'Agora';
  if (diff < hr) return `Há ${Math.floor(diff / min)} min`;
  if (diff < day) return `Há ${Math.floor(diff / hr)} h`;
  if (diff < 7 * day) return `Há ${Math.floor(diff / day)} dias`;
  return new Date(timestamp).toLocaleDateString('pt-BR');
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
