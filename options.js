/**
 * WebNotes Sync - Controller da Página de Configurações
 */

const service = new WebNotesService();

const dom = {
  selectLanguage: document.getElementById('select-language'),
  statCount: document.getElementById('stat-count'),
  statLocal: document.getElementById('stat-local'),
  statSync: document.getElementById('stat-sync'),
  nativeSyncPill: document.getElementById('native-sync-pill'),
  btnForceNativeSync: document.getElementById('btn-force-native-sync'),
  nativeSyncFeedback: document.getElementById('native-sync-feedback'),
  gdriveStatusPill: document.getElementById('gdrive-status-pill'),
  gdriveAdvancedBox: document.getElementById('gdrive-advanced-box'),
  gdriveClientId: document.getElementById('gdrive-client-id'),
  gdriveRedirectUrl: document.getElementById('gdrive-redirect-url'),
  btnCopyRedirect: document.getElementById('btn-copy-redirect'),
  btnConnectGdrive: document.getElementById('btn-connect-gdrive'),
  btnSyncGdrive: document.getElementById('btn-sync-gdrive'),
  btnDisconnectGdrive: document.getElementById('btn-disconnect-gdrive'),
  gdriveAutoSync: document.getElementById('gdrive-auto-sync'),
  gdriveSyncFeedback: document.getElementById('gdrive-sync-feedback'),
  gdriveInfoContainer: document.getElementById('gdrive-info-container'),
  gdriveFileStatus: document.getElementById('gdrive-file-status'),
  gistStatusPill: document.getElementById('gist-status-pill'),
  gistToken: document.getElementById('gist-token'),
  gistAutoSync: document.getElementById('gist-auto-sync'),
  btnSaveGist: document.getElementById('btn-save-gist'),
  gistSyncFeedback: document.getElementById('gist-sync-feedback'),
  gistLinkContainer: document.getElementById('gist-link-container'),
  gistUrl: document.getElementById('gist-url'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnExportMd: document.getElementById('btn-export-md'),
  btnTriggerImport: document.getElementById('btn-trigger-import'),
  inputImportFile: document.getElementById('input-import-file'),
  importFeedback: document.getElementById('import-feedback'),
  btnWipeAll: document.getElementById('btn-wipe-all'),
  toast: document.getElementById('toast')
};

document.addEventListener('DOMContentLoaded', async () => {
  await service.init();
  if (typeof MyNoteBlocksI18n !== 'undefined') {
    await MyNoteBlocksI18n.init(service.getConfig().language || 'auto');
    MyNoteBlocksI18n.applyToDocument();
  }
  loadConfigUI();
  await refreshStorageStats();
  setupEventListeners();
});

function loadConfigUI() {
  const cfg = service.getConfig();

  // Idioma
  if (dom.selectLanguage) {
    dom.selectLanguage.value = cfg.language || 'auto';
  }

  // Sync Nativo
  if (dom.nativeSyncPill) {
    const nativeStatus = service.lastSyncStatus && service.lastSyncStatus.native;
    if (nativeStatus && !nativeStatus.ok) {
      dom.nativeSyncPill.className = 'badge-pill badge-warning';
      dom.nativeSyncPill.textContent = nativeStatus.quotaExceeded
        ? t('nativeSyncQuotaPill', [], 'Cota Cheia (100 KB)')
        : t('nativeSyncWarnPill', [], 'Atenção');
    } else {
      dom.nativeSyncPill.className = 'badge-pill badge-success';
      dom.nativeSyncPill.textContent = t('nativeSyncActivePill', [], 'Ativo & Grátis');
    }
  }

  // Google Drive: exibe painel avançado aberto apenas se manifest.json ainda não tiver Client ID oficial
  if (dom.gdriveAdvancedBox) {
    const hasOfficial = service.hasOfficialManifestOAuth();
    dom.gdriveAdvancedBox.open = !hasOfficial;
  }
  if (dom.gdriveClientId) {
    dom.gdriveClientId.value = cfg.googleDriveClientId || '';
  }
  if (dom.gdriveRedirectUrl) {
    const redirectUrl = service.getGoogleDriveRedirectUrl();
    dom.gdriveRedirectUrl.textContent = redirectUrl || 'chrome-extension://<id>';
  }

  const isDriveConnected = Boolean(cfg.googleDriveToken || cfg.googleDriveFileId);
  if (isDriveConnected) {
    dom.gdriveStatusPill.className = 'badge-pill badge-success';
    dom.gdriveStatusPill.textContent = cfg.googleDriveToken
      ? t('gdriveConnected', [], 'Conectado')
      : t('gdrivePending', [], 'Sessão Pendente');
    dom.btnConnectGdrive.style.display = cfg.googleDriveToken ? 'none' : 'inline-flex';
    dom.btnSyncGdrive.style.display = 'inline-flex';
    dom.btnDisconnectGdrive.style.display = 'inline-flex';
    dom.gdriveInfoContainer.style.display = 'block';
    if (cfg.lastGoogleDriveSyncTime) {
      dom.gdriveFileStatus.textContent = new Date(cfg.lastGoogleDriveSyncTime).toLocaleString();
    }
  } else {
    dom.gdriveStatusPill.className = 'badge-pill badge-warning';
    dom.gdriveStatusPill.textContent = t('gdriveDisconnected', [], 'Desconectado');
    dom.btnConnectGdrive.style.display = 'inline-flex';
    dom.btnSyncGdrive.style.display = 'none';
    dom.btnDisconnectGdrive.style.display = 'none';
    dom.gdriveInfoContainer.style.display = 'none';
  }

  dom.gdriveAutoSync.checked = !!cfg.autoGoogleDriveSync;

  // GitHub Gist
  if (cfg.gistToken) {
    dom.gistToken.value = cfg.gistToken;
    dom.gistStatusPill.className = 'badge-pill badge-success';
    dom.gistStatusPill.textContent = t('gistConfiguredPill', [], 'Configurado');
  }

  dom.gistAutoSync.checked = !!cfg.autoGistSync;

  if (cfg.gistId) {
    dom.gistLinkContainer.style.display = 'block';
    dom.gistUrl.href = `https://gist.github.com/${cfg.gistId}`;
  }
}

async function refreshStorageStats() {
  const stats = await service.getStorageStats();
  if (dom.statCount) dom.statCount.textContent = stats.notesCount;
  if (dom.statLocal) dom.statLocal.textContent = `${(stats.localBytes / 1024).toFixed(1)} KB`;
  if (dom.statSync) dom.statSync.textContent = `${(stats.syncBytes / 1024).toFixed(1)} KB / 100 KB`;
}

function setupEventListeners() {
  // Seletor de idioma (atualiza na hora!)
  if (dom.selectLanguage) {
    dom.selectLanguage.addEventListener('change', async () => {
      const lang = dom.selectLanguage.value;
      await service.saveConfig({ language: lang });
      if (typeof MyNoteBlocksI18n !== 'undefined') {
        await MyNoteBlocksI18n.init(lang);
        MyNoteBlocksI18n.applyToDocument();
      }
      loadConfigUI();
      showToast(t('toastLanguageUpdated', [], '🌐 Idioma atualizado!'));
    });
  }

  // Sincronização Nativa Manual (Push/Pull)
  if (dom.btnForceNativeSync) {
    dom.btnForceNativeSync.addEventListener('click', async () => {
      dom.btnForceNativeSync.disabled = true;
      dom.nativeSyncFeedback.textContent = '🔄 Sincronizando com perfil do navegador...';
      try {
        const res = await service.forceChromeSync();
        if (res.errors > 0) {
          dom.nativeSyncFeedback.innerHTML = `<span style="color:var(--warning)">⚠️ Concluído com ${res.errors} aviso(s)${res.quotaExceeded ? ' (cota de 100 KB atingida)' : ''}.</span>`;
        } else {
          dom.nativeSyncFeedback.innerHTML = `✅ Sincronizado! (${res.pulled} recebida(s), ${res.pushed} enviada(s))`;
        }
        loadConfigUI();
        await refreshStorageStats();
      } catch (err) {
        dom.nativeSyncFeedback.innerHTML = `<span style="color:var(--danger)">❌ Erro: ${err.message}</span>`;
      } finally {
        dom.btnForceNativeSync.disabled = false;
      }
    });
  }

  // Copiar Redirect URL do Google Drive
  if (dom.btnCopyRedirect) {
    dom.btnCopyRedirect.addEventListener('click', async () => {
      const url = service.getGoogleDriveRedirectUrl();
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        showToast('📋 URL de redirecionamento copiada!');
      } catch (e) {
        showToast('Copie manualmente a URL exibida.');
      }
    });
  }

  // Salvar Client ID ao alterar
  if (dom.gdriveClientId) {
    dom.gdriveClientId.addEventListener('change', async () => {
      await service.saveConfig({ googleDriveClientId: dom.gdriveClientId.value.trim() });
      showToast('Client ID salvo.');
    });
  }

  // Conectar com Google Drive via OAuth2 (chrome.identity)
  dom.btnConnectGdrive.addEventListener('click', async () => {
    dom.btnConnectGdrive.disabled = true;
    dom.gdriveSyncFeedback.textContent = '🔄 Autenticando com Google Drive...';

    try {
      if (dom.gdriveClientId) {
        await service.saveConfig({ googleDriveClientId: dom.gdriveClientId.value.trim() });
      }
      const token = await service.getGoogleDriveAuthToken(true);
      await service.saveConfig({ autoGoogleDriveSync: dom.gdriveAutoSync.checked });
      const res = await service.syncWithGoogleDrive(token);

      dom.gdriveSyncFeedback.innerHTML = `✅ Conectado com sucesso! (${res.totalNotes} notas no Drive)`;
      showToast('☁️ Google Drive conectado e sincronizado!');
      loadConfigUI();
      await refreshStorageStats();
    } catch (err) {
      console.error(err);
      dom.gdriveSyncFeedback.innerHTML = `<span style="color:var(--danger)">❌ Erro: ${err.message}</span>`;
    } finally {
      dom.btnConnectGdrive.disabled = false;
    }
  });

  // Sincronizar Google Drive manualmente
  dom.btnSyncGdrive.addEventListener('click', async () => {
    dom.btnSyncGdrive.disabled = true;
    dom.gdriveSyncFeedback.textContent = '🔄 Sincronizando com Google Drive...';

    try {
      if (dom.gdriveClientId) {
        await service.saveConfig({ googleDriveClientId: dom.gdriveClientId.value.trim() });
      }
      const res = await service.syncWithGoogleDrive({ interactive: true });
      dom.gdriveSyncFeedback.innerHTML = `✅ Sincronizado! (${res.totalNotes} notas salvas)`;
      showToast('☁️ Sincronização com Google Drive concluída!');
      loadConfigUI();
      await refreshStorageStats();
    } catch (err) {
      console.error(err);
      dom.gdriveSyncFeedback.innerHTML = `<span style="color:var(--danger)">❌ Erro: ${err.message}</span>`;
    } finally {
      dom.btnSyncGdrive.disabled = false;
    }
  });

  // Desconectar Google Drive
  dom.btnDisconnectGdrive.addEventListener('click', async () => {
    if (confirm('Deseja desconectar a sincronização com o Google Drive?')) {
      await service.disconnectGoogleDrive();
      dom.gdriveSyncFeedback.textContent = 'Desconectado.';
      loadConfigUI();
      showToast('Google Drive desconectado.');
    }
  });

  // Checkbox auto-sync Google Drive
  dom.gdriveAutoSync.addEventListener('change', async () => {
    await service.saveConfig({ autoGoogleDriveSync: dom.gdriveAutoSync.checked });
    showToast(`Sincronização automática com Drive ${dom.gdriveAutoSync.checked ? 'ativada' : 'desativada'}`);
  });

  // Salvar token e sincronizar com Gist
  dom.btnSaveGist.addEventListener('click', async () => {
    const token = dom.gistToken.value.trim();
    const autoSync = dom.gistAutoSync.checked;

    if (!token) {
      alert('Por favor, informe o Personal Access Token do GitHub.');
      return;
    }

    dom.btnSaveGist.disabled = true;
    dom.gistSyncFeedback.textContent = '🔄 Conectando à nuvem do GitHub...';

    try {
      await service.saveConfig({ gistToken: token, autoGistSync: autoSync });
      const res = await service.syncWithGist(token);

      dom.gistSyncFeedback.innerHTML = `✅ Sincronizado com sucesso! (${res.totalNotes} notas salvas na nuvem)`;
      dom.gistStatusPill.className = 'badge-pill badge-success';
      dom.gistStatusPill.textContent = 'Sincronizado';

      if (res.url) {
        dom.gistLinkContainer.style.display = 'block';
        dom.gistUrl.href = res.url;
      }

      showToast('☁️ Backup na nuvem concluído com sucesso!');
      await refreshStorageStats();
    } catch (err) {
      console.error(err);
      dom.gistSyncFeedback.innerHTML = `<span style="color:var(--danger)">❌ Erro: ${err.message}</span>`;
      alert(`Falha ao conectar com o GitHub: ${err.message}`);
    } finally {
      dom.btnSaveGist.disabled = false;
    }
  });

  // Exportar JSON
  dom.btnExportJson.addEventListener('click', () => {
    const json = service.exportAsJSON();
    download(json, `webnotes_backup_${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
    showToast('💾 Arquivo JSON gerado!');
  });

  // Exportar Markdown
  dom.btnExportMd.addEventListener('click', () => {
    const md = service.exportAsMarkdown();
    download(md, `webnotes_export_${new Date().toISOString().slice(0, 10)}.md`, 'text/markdown');
    showToast('📄 Arquivo Markdown gerado!');
  });

  // Importar JSON
  dom.btnTriggerImport.addEventListener('click', () => {
    dom.inputImportFile.click();
  });

  dom.inputImportFile.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const result = await service.importFromJSON(evt.target.result);
        dom.importFeedback.textContent = `✅ ${result.count} notas restauradas!`;
        showToast(`Importação concluída: ${result.count} notas restauradas`);
        await refreshStorageStats();
      } catch (err) {
        dom.importFeedback.innerHTML = `<span style="color:var(--danger)">❌ ${err.message}</span>`;
        alert(`Erro na importação: ${err.message}`);
      }
    };
    reader.readAsText(file);
  });

  // Limpar todas as notas
  dom.btnWipeAll.addEventListener('click', async () => {
    const prompt1 = confirm('ATENÇÃO: Você tem certeza que deseja excluir TODAS as suas notas?');
    if (!prompt1) return;

    const prompt2 = prompt('Digite APAGAR para confirmar a exclusão definitiva:');
    if (prompt2 !== 'APAGAR') {
      alert('Operação cancelada.');
      return;
    }

    // Deleta todas as notas
    for (const noteId of Array.from(service.cache.keys())) {
      await service.deleteNote(noteId);
    }
    await service.saveScratchpad('');

    await refreshStorageStats();
    showToast('Todas as notas foram apagadas.');
    alert('Todas as notas deste navegador foram excluídas com sucesso.');
  });
}

function download(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function showToast(msg) {
  if (!dom.toast) return;
  dom.toast.textContent = msg;
  dom.toast.classList.add('show');
  setTimeout(() => dom.toast.classList.remove('show'), 2500);
}
