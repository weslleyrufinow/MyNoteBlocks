/**
 * MyNoteBlocks - Sync & Storage Service
 * Gerencia persistência local-first, sincronização nativa (chrome.storage.sync com chunking)
 * e backup na nuvem externa (Google Drive API v3 & GitHub Gist API).
 */

const SYNC_PREFIX = 'wn_n_';
const SYNC_CHUNK_PREFIX = 'wn_c_';
const INDEX_KEY = 'wn_index';
const CONFIG_KEY = 'wn_config';
const CONFIG_SYNC_KEY = 'wn_config_sync';
const SCRATCHPAD_KEY = 'wn_scratchpad';
const SCRATCHPAD_META_KEY = 'wn_scratchpad_meta';
const DELETED_KEY = 'wn_deleted';
const SYNC_ITEM_MAX_BYTES = 7500; // Margem segura abaixo do limite de 8192 bytes do chrome.storage.sync
const SYNC_CHUNK_CHAR_SIZE = 5500; // Margem segura para UTF-8 e escaping JSON
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const GITHUB_OAUTH_CLIENT_ID = 'Ov23liHbFLZkadCetROi';
const GIST_BACKUP_FILENAME = 'webnotes_sync_backup.json';

class WebNotesService {
  get isChromeStorageAvailable() {
    return typeof chrome !== 'undefined' && chrome !== null && Boolean(chrome.storage);
  }

  constructor() {
    this.cache = new Map();
    this.scratchpad = '';
    this.scratchpadUpdatedAt = 0;
    this.deletedNotes = {}; // { [noteId]: deletedAtTimestamp }
    this.config = {
      theme: 'auto', // 'auto', 'dark', 'light'
      language: 'auto', // 'auto', 'en', 'pt_BR', 'es', 'fr', 'de', 'it', 'ja', 'zh_CN'
      paperStyle: 'standard', // 'standard', 'vintage', 'lined', 'sticky'
      gistToken: '',
      gistId: '',
      autoGistSync: false,
      lastGistSyncTime: 0,
      githubClientId: '',
      githubUsername: '',
      localBackupEnabled: false,
      localBackupFolderName: '',
      lastLocalBackupTime: 0,
      googleDriveClientId: '',
      googleDriveToken: '',
      googleDriveTokenExpiresAt: 0,
      googleDriveFileId: '',
      autoGoogleDriveSync: false,
      lastGoogleDriveSyncTime: 0
    };
    this.lastSyncStatus = {
      native: { ok: true, error: null, quotaExceeded: false, lastSyncTime: 0 },
      drive: { ok: true, error: null, lastSyncTime: 0 },
      gist: { ok: true, error: null, lastSyncTime: 0 }
    };
    this._autoCloudSyncTimer = null;
    this._gdriveSyncInFlight = null;
    this._gistSyncInFlight = null;
    this.listeners = new Set();
  }

  // Inscreve ouvintes para mudanças em notas
  subscribe(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  notifyListeners(eventType, data) {
    for (const listener of this.listeners) {
      try {
        listener(eventType, data);
      } catch (err) {
        console.error('Listener error:', err);
      }
    }
  }

  // Normaliza o contexto de uma URL
  parseContext(urlStr, title = '') {
    if (!urlStr || urlStr.startsWith('chrome://') || urlStr.startsWith('chrome-extension://') || urlStr.startsWith('about:')) {
      return {
        isValid: false,
        hostname: 'Navegador',
        cleanUrl: urlStr || '',
        domainKey: 'browser_internal',
        pageKey: 'browser_internal',
        pageTitle: title || 'Página Interna',
        faviconUrl: ''
      };
    }

    try {
      const parsed = new URL(urlStr);
      const hostname = parsed.hostname.replace(/^www\./, '');
      const cleanUrl = `${parsed.origin}${parsed.pathname}`;
      const faviconUrl = `https://www.google.com/s2/favicons?domain=${hostname}&sz=32`;

      return {
        isValid: true,
        hostname: hostname,
        cleanUrl: cleanUrl,
        fullUrl: urlStr,
        domainKey: `domain:${hostname}`,
        pageKey: `page:${cleanUrl}`,
        pageTitle: title || hostname,
        faviconUrl: faviconUrl
      };
    } catch (e) {
      return {
        isValid: false,
        hostname: 'Desconhecido',
        cleanUrl: urlStr,
        domainKey: 'unknown',
        pageKey: 'unknown',
        pageTitle: title || 'Página',
        faviconUrl: ''
      };
    }
  }

  // Helpers seguros para chrome.storage (suportam callback + lastError)
  _storageGet(area, keys) {
    return new Promise((resolve, reject) => {
      try {
        area.get(keys, (res) => {
          if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(res || {});
          }
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  _storageSet(area, items) {
    return new Promise((resolve, reject) => {
      try {
        area.set(items, () => {
          if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve();
          }
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  _storageRemove(area, keys) {
    return new Promise((resolve, reject) => {
      try {
        area.remove(keys, () => {
          if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve();
          }
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  _getUtf8ByteLength(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str).length;
    }
    return unescape(encodeURIComponent(str)).length;
  }

  _pruneOldTombstones() {
    const cutoff = Date.now() - TOMBSTONE_TTL_MS;
    for (const [id, ts] of Object.entries(this.deletedNotes)) {
      if (!ts || ts < cutoff) {
        delete this.deletedNotes[id];
      }
    }
  }

  async _writeItemToChromeSync(baseKey, chunkPrefix, valueObj, existingSyncItems = null) {
    if (!this.isChromeStorageAvailable || !chrome.storage.sync) {
      return { ok: false, error: 'chrome.storage.sync indisponível', quotaExceeded: false };
    }

    const jsonStr = JSON.stringify(valueObj);
    const totalBytes = this._getUtf8ByteLength(baseKey) + this._getUtf8ByteLength(jsonStr);

    // Descobre chunks antigos para limpeza
    let oldChunkKeys = [];
    if (existingSyncItems) {
      oldChunkKeys = Object.keys(existingSyncItems).filter((k) => k.startsWith(chunkPrefix));
    } else {
      try {
        const allSync = await this._storageGet(chrome.storage.sync, null);
        oldChunkKeys = Object.keys(allSync).filter((k) => k.startsWith(chunkPrefix));
      } catch (e) {}
    }

    if (totalBytes <= SYNC_ITEM_MAX_BYTES) {
      await this._storageSet(chrome.storage.sync, { [baseKey]: valueObj });
      if (oldChunkKeys.length > 0) {
        await this._storageRemove(chrome.storage.sync, oldChunkKeys);
      }
      return { ok: true, chunked: false };
    }

    // Fatiamento automático (chunking) para itens maiores que ~7.5 KB
    const chunks = [];
    for (let i = 0; i < jsonStr.length; i += SYNC_CHUNK_CHAR_SIZE) {
      chunks.push(jsonStr.slice(i, i + SYNC_CHUNK_CHAR_SIZE));
    }

    const payload = {
      [baseKey]: {
        __chunked: true,
        count: chunks.length,
        updatedAt: valueObj.updatedAt || Date.now(),
        id: valueObj.id || baseKey
      }
    };
    chunks.forEach((chunk, idx) => {
      payload[`${chunkPrefix}${idx}`] = chunk;
    });

    await this._storageSet(chrome.storage.sync, payload);

    // Remove chunks excedentes caso o item tenha encolhido
    const obsoleteKeys = oldChunkKeys.filter((k) => {
      const idx = Number(k.slice(chunkPrefix.length));
      return Number.isNaN(idx) || idx >= chunks.length;
    });
    if (obsoleteKeys.length > 0) {
      await this._storageRemove(chrome.storage.sync, obsoleteKeys);
    }

    return { ok: true, chunked: true, chunks: chunks.length };
  }

  _readItemFromSyncMap(syncItems, baseKey, chunkPrefix) {
    const raw = syncItems[baseKey];
    if (!raw) return null;
    if (typeof raw === 'object' && raw.__chunked) {
      const parts = [];
      for (let i = 0; i < raw.count; i++) {
        const part = syncItems[`${chunkPrefix}${i}`];
        if (typeof part !== 'string') {
          console.warn(`[MyNoteBlocks] Chunk ausente (${chunkPrefix}${i}) ao remontar ${baseKey}`);
          return null;
        }
        parts.push(part);
      }
      try {
        return JSON.parse(parts.join(''));
      } catch (e) {
        console.warn(`[MyNoteBlocks] Falha ao fazer parse de chunks de ${baseKey}:`, e);
        return null;
      }
    }
    return raw;
  }

  async _removeItemFromChromeSync(baseKey, chunkPrefix) {
    if (!this.isChromeStorageAvailable || !chrome.storage.sync) return;
    const allSync = await this._storageGet(chrome.storage.sync, null);
    const keysToRemove = [baseKey, ...Object.keys(allSync).filter((k) => k.startsWith(chunkPrefix))];
    await this._storageRemove(chrome.storage.sync, keysToRemove);
  }

  _recordNativeSyncResult(ok, error = null) {
    const errMsg = error ? (error.message || String(error)) : null;
    const quotaExceeded = Boolean(errMsg && /QUOTA|MAX_WRITE|exceeded/i.test(errMsg));
    this.lastSyncStatus.native = {
      ok,
      error: errMsg,
      quotaExceeded,
      lastSyncTime: ok ? Date.now() : this.lastSyncStatus.native.lastSyncTime
    };
  }

  // Inicializa o serviço carregando dados do storage
  async init(options = {}) {
    if (!this.isChromeStorageAvailable) {
      // Ambiente de teste / fallback
      return this.loadFallback();
    }

    try {
      // 1. Carrega configurações locais
      const cfgResult = await this._storageGet(chrome.storage.local, CONFIG_KEY);
      if (cfgResult && cfgResult[CONFIG_KEY]) {
        this.config = { ...this.config, ...cfgResult[CONFIG_KEY] };
      }

      // 2. Carrega rascunho rápido e metadado de data
      const scratchResult = await this._storageGet(chrome.storage.local, [SCRATCHPAD_KEY, SCRATCHPAD_META_KEY]);
      this.scratchpad = (scratchResult && scratchResult[SCRATCHPAD_KEY]) || '';
      this.scratchpadUpdatedAt = (scratchResult && scratchResult[SCRATCHPAD_META_KEY] && scratchResult[SCRATCHPAD_META_KEY].updatedAt) || 0;

      // 3. Carrega tombstones de notas deletadas
      const deletedResult = await this._storageGet(chrome.storage.local, DELETED_KEY);
      if (deletedResult && deletedResult[DELETED_KEY] && typeof deletedResult[DELETED_KEY] === 'object') {
        this.deletedNotes = { ...deletedResult[DELETED_KEY] };
        this._pruneOldTombstones();
      }

      // 4. Carrega notas locais
      this.cache.clear();
      const localNotes = await this.getAllFromLocalStorage();
      for (const note of localNotes) {
        this.cache.set(note.id, note);
      }

      // 5. Sincroniza bidirecionalmente com chrome.storage.sync (se disponível)
      await this.pullFromChromeSync({ pushMissing: true });

      // 6. Se Google Drive Auto-Sync estiver ativo e configurado, puxa atualizações silenciosamente
      if (!options.skipCloudPull && this.config.autoGoogleDriveSync && this.isGoogleDriveConfigured()) {
        this.syncWithGoogleDrive({ interactive: false }).catch((err) => {
          console.warn('[MyNoteBlocks] Pull inicial do Google Drive ignorado:', err.message);
        });
      }

      return true;
    } catch (err) {
      console.warn('Erro ao inicializar WebNotesService:', err);
      return false;
    }
  }

  // Carregamento via storage local
  async getAllFromLocalStorage() {
    if (!this.isChromeStorageAvailable) return [];
    const items = await this._storageGet(chrome.storage.local, null);
    const notes = [];
    for (const [key, value] of Object.entries(items)) {
      if (key.startsWith(SYNC_PREFIX) && value && typeof value === 'object' && value.id) {
        notes.push(value);
      }
    }
    return notes;
  }

  // Sincronização bidirecional com chrome.storage.sync (Google/Edge nativo)
  async pullFromChromeSync(options = { pushMissing: true }) {
    if (!this.isChromeStorageAvailable || !chrome.storage.sync) {
      return { pulled: 0, pushed: 0, errors: 0, quotaExceeded: false };
    }

    let pulled = 0;
    let pushed = 0;
    let errors = 0;

    try {
      const syncItems = await this._storageGet(chrome.storage.sync, null);

      // A. Mescla tombstones de deleção
      if (syncItems[DELETED_KEY] && typeof syncItems[DELETED_KEY] === 'object') {
        let deletedChanged = false;
        for (const [id, delTs] of Object.entries(syncItems[DELETED_KEY])) {
          if (!this.deletedNotes[id] || delTs > this.deletedNotes[id]) {
            this.deletedNotes[id] = delTs;
            deletedChanged = true;
          }
        }
        this._pruneOldTombstones();
        if (deletedChanged) {
          await this._storageSet(chrome.storage.local, { [DELETED_KEY]: this.deletedNotes });
        }
      }

      // B. Restaura configurações portáteis do sync se o local ainda não estiver configurado
      if (syncItems[CONFIG_SYNC_KEY] && typeof syncItems[CONFIG_SYNC_KEY] === 'object') {
        const remoteCfg = syncItems[CONFIG_SYNC_KEY];
        const mergedCfg = { ...this.config };
        let cfgUpdated = false;
        const portableFields = [
          'theme',
          'language',
          'paperStyle',
          'autoGoogleDriveSync',
          'googleDriveClientId',
          'googleDriveFileId',
          'autoGistSync',
          'gistId'
        ];
        for (const field of portableFields) {
          if (remoteCfg[field] !== undefined && remoteCfg[field] !== '' && !mergedCfg[field]) {
            mergedCfg[field] = remoteCfg[field];
            cfgUpdated = true;
          }
        }
        if (cfgUpdated) {
          this.config = mergedCfg;
          await this._storageSet(chrome.storage.local, { [CONFIG_KEY]: this.config });
        }
      }

      // C. Restaura/mescla Rascunho Rápido (suporta formato legado string e novo formato objeto/chunked)
      const remoteScratchRaw = this._readItemFromSyncMap(syncItems, SCRATCHPAD_KEY, `${SYNC_CHUNK_PREFIX}scratchpad_`);
      if (remoteScratchRaw !== null && remoteScratchRaw !== undefined) {
        const remoteContent = typeof remoteScratchRaw === 'string' ? remoteScratchRaw : (remoteScratchRaw.content || '');
        const remoteTs = typeof remoteScratchRaw === 'object' ? (remoteScratchRaw.updatedAt || 1) : 1;

        if (remoteContent && (!this.scratchpad || remoteTs > this.scratchpadUpdatedAt)) {
          this.scratchpad = remoteContent;
          this.scratchpadUpdatedAt = remoteTs;
          await this._storageSet(chrome.storage.local, {
            [SCRATCHPAD_KEY]: this.scratchpad,
            [SCRATCHPAD_META_KEY]: { updatedAt: this.scratchpadUpdatedAt }
          });
          pulled++;
        }
      }

      // D. Pull de notas do chrome.storage.sync (suportando chunking)
      const remoteNotesMap = new Map();
      for (const key of Object.keys(syncItems)) {
        if (key.startsWith(SYNC_PREFIX)) {
          const noteId = key.slice(SYNC_PREFIX.length);
          const noteObj = this._readItemFromSyncMap(syncItems, key, `${SYNC_CHUNK_PREFIX}${noteId}_`);
          if (noteObj && noteObj.id) {
            remoteNotesMap.set(noteObj.id, noteObj);
          }
        }
      }

      for (const [noteId, remoteNote] of remoteNotesMap.entries()) {
        const deletedAt = this.deletedNotes[noteId] || 0;
        if (deletedAt > (remoteNote.updatedAt || 0)) {
          // Nota foi deletada localmente depois da versão remota -> remove do sync
          try {
            await this._removeItemFromChromeSync(SYNC_PREFIX + noteId, `${SYNC_CHUNK_PREFIX}${noteId}_`);
          } catch (e) {}
          continue;
        }

        const localNote = this.cache.get(noteId);
        if (!localNote || (remoteNote.updatedAt || 0) > (localNote.updatedAt || 0)) {
          const syncedNote = { ...remoteNote, synced: true };
          this.cache.set(noteId, syncedNote);
          await this._storageSet(chrome.storage.local, { [SYNC_PREFIX + noteId]: syncedNote });
          pulled++;
        }
      }

      // Remove notas locais que foram deletadas remotamente
      for (const [noteId, localNote] of Array.from(this.cache.entries())) {
        const deletedAt = this.deletedNotes[noteId] || 0;
        if (deletedAt > (localNote.updatedAt || 0)) {
          this.cache.delete(noteId);
          await this._storageRemove(chrome.storage.local, SYNC_PREFIX + noteId);
          pulled++;
        }
      }

      // E. Push de notas locais que faltam ou estão mais novas no chrome.storage.sync
      if (options.pushMissing) {
        for (const [noteId, localNote] of this.cache.entries()) {
          const remoteNote = remoteNotesMap.get(noteId);
          if (!remoteNote || (localNote.updatedAt || 0) > (remoteNote.updatedAt || 0)) {
            try {
              const noteToSync = { ...localNote, synced: true };
              await this._writeItemToChromeSync(
                SYNC_PREFIX + noteId,
                `${SYNC_CHUNK_PREFIX}${noteId}_`,
                noteToSync,
                syncItems
              );
              this.cache.set(noteId, noteToSync);
              await this._storageSet(chrome.storage.local, { [SYNC_PREFIX + noteId]: noteToSync });
              pushed++;
            } catch (pushErr) {
              errors++;
              this._recordNativeSyncResult(false, pushErr);
              console.warn(`[MyNoteBlocks] Falha ao enviar nota ${noteId} para chrome.storage.sync:`, pushErr.message);
            }
          }
        }

        // Push do scratchpad local se não existir no sync ou for mais novo
        if (this.scratchpad) {
          const remoteTs = remoteScratchRaw && typeof remoteScratchRaw === 'object'
            ? (remoteScratchRaw.updatedAt || 0)
            : (remoteScratchRaw ? 1 : 0);
          if (!remoteScratchRaw || this.scratchpadUpdatedAt > remoteTs) {
            try {
              await this._writeItemToChromeSync(
                SCRATCHPAD_KEY,
                `${SYNC_CHUNK_PREFIX}scratchpad_`,
                { content: this.scratchpad, updatedAt: this.scratchpadUpdatedAt || Date.now() },
                syncItems
              );
              pushed++;
            } catch (e) {
              errors++;
              this._recordNativeSyncResult(false, e);
            }
          }
        }
      }

      if (errors === 0) {
        this._recordNativeSyncResult(true);
      }

      if (pulled > 0) {
        this.notifyListeners('sync_completed', { count: pulled, pushed });
      }

      return {
        pulled,
        pushed,
        errors,
        quotaExceeded: this.lastSyncStatus.native.quotaExceeded
      };
    } catch (e) {
      this._recordNativeSyncResult(false, e);
      console.warn('Não foi possível sincronizar com chrome.storage.sync:', e);
      return { pulled, pushed, errors: errors + 1, quotaExceeded: this.lastSyncStatus.native.quotaExceeded };
    }
  }

  async forceChromeSync() {
    return this.pullFromChromeSync({ pushMissing: true });
  }

  scheduleAutoCloudSync() {
    if (this._autoCloudSyncTimer) {
      clearTimeout(this._autoCloudSyncTimer);
    }
    this._autoCloudSyncTimer = setTimeout(() => {
      this._autoCloudSyncTimer = null;
      if (this.config.autoGistSync && this.config.gistToken) {
        this.syncWithGist().catch((err) => console.warn('Falha no auto sync Gist:', err.message));
      }
      if (this.config.autoGoogleDriveSync && this.isGoogleDriveConfigured()) {
        this.syncWithGoogleDrive({ interactive: false }).catch((err) => {
          console.warn('Falha no auto sync Google Drive:', err.message);
        });
      }
      if (this.config.localBackupEnabled && typeof LocalFolderBackup !== 'undefined') {
        LocalFolderBackup.writeBackup(this.exportAsJSON(), { requestPermission: false })
          .then((res) => {
            if (res && res.ok) {
              this.saveConfig({
                lastLocalBackupTime: res.timestamp,
                localBackupFolderName: res.folderName || this.config.localBackupFolderName
              }).catch(() => {});
            }
          })
          .catch(() => {});
      }
    }, 1500);
  }

  getBackupProtectionStatus() {
    const providers = [];
    const cfg = this.config || {};

    if (cfg.autoGoogleDriveSync && (cfg.googleDriveToken || cfg.googleDriveFileId)) {
      providers.push('gdrive');
    }
    if (cfg.autoGistSync && cfg.gistToken) {
      providers.push('github');
    }
    if (cfg.localBackupEnabled && cfg.localBackupFolderName) {
      providers.push('local_folder');
    }

    const nativeStatus = (this.lastSyncStatus && this.lastSyncStatus.native) || { ok: true, quotaExceeded: false };
    const isProtected = providers.length > 0;
    let level = 'browser_only';
    if (isProtected) {
      level = 'protected';
    } else if (!nativeStatus.ok) {
      level = 'warning';
    }

    return {
      isProtected,
      level,
      providers,
      nativeOk: Boolean(nativeStatus.ok),
      nativeQuotaExceeded: Boolean(nativeStatus.quotaExceeded)
    };
  }

  // Salva nota no storage local e dispara sync
  async saveNote(note) {
    if (!note.id) {
      note.id = 'note_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
      note.createdAt = Date.now();
    }
    note.updatedAt = Date.now();
    note.synced = false;

    // Se estava marcada como deletada, remove tombstone
    if (this.deletedNotes[note.id]) {
      delete this.deletedNotes[note.id];
      if (this.isChromeStorageAvailable) {
        await this._storageSet(chrome.storage.local, { [DELETED_KEY]: this.deletedNotes });
      }
    }

    // Atualiza cache em memória
    this.cache.set(note.id, note);

    const key = SYNC_PREFIX + note.id;

    // 1. Salva imediatamente no chrome.storage.local (instantâneo, 0ms)
    if (this.isChromeStorageAvailable) {
      await this._storageSet(chrome.storage.local, { [key]: note });
    }

    // 2. Dispara persistência na nuvem nativa (chrome.storage.sync com chunking)
    if (this.isChromeStorageAvailable && chrome.storage.sync) {
      try {
        await this._writeItemToChromeSync(key, `${SYNC_CHUNK_PREFIX}${note.id}_`, { ...note, synced: true });
        note.synced = true;
        this.cache.set(note.id, note);
        await this._storageSet(chrome.storage.local, { [key]: note });
        this._recordNativeSyncResult(true);
      } catch (syncErr) {
        this._recordNativeSyncResult(false, syncErr);
        console.warn('Alerta chrome.storage.sync:', syncErr.message);
      }
    }

    // 3. Agenda auto-sync na nuvem externa (Gist / Google Drive) com debounce
    this.scheduleAutoCloudSync();

    this.notifyListeners('note_saved', note);
    return note;
  }

  // Deleta uma nota
  async deleteNote(noteId) {
    this.cache.delete(noteId);
    const key = SYNC_PREFIX + noteId;
    this.deletedNotes[noteId] = Date.now();
    this._pruneOldTombstones();

    if (this.isChromeStorageAvailable) {
      await this._storageRemove(chrome.storage.local, key);
      await this._storageSet(chrome.storage.local, { [DELETED_KEY]: this.deletedNotes });

      if (chrome.storage.sync) {
        try {
          await this._removeItemFromChromeSync(key, `${SYNC_CHUNK_PREFIX}${noteId}_`);
          await this._storageSet(chrome.storage.sync, { [DELETED_KEY]: this.deletedNotes });
          this._recordNativeSyncResult(true);
        } catch (e) {
          this._recordNativeSyncResult(false, e);
        }
      }
    }

    this.scheduleAutoCloudSync();

    this.notifyListeners('note_deleted', { id: noteId });
    return true;
  }

  // Busca nota pelo contexto (domínio ou página exata)
  getNoteForContext(type, targetKey) {
    for (const note of this.cache.values()) {
      if (note.type === type && note.targetKey === targetKey) {
        return note;
      }
    }
    return null;
  }

  // Conta quantas notas existem para um determinado domínio
  getNotesCountForDomain(hostname) {
    if (!hostname) return 0;
    let count = 0;
    for (const note of this.cache.values()) {
      if (note.hostname === hostname) {
        count++;
      }
    }
    return count;
  }

  // Retorna todas as notas para um determinado domínio
  getNotesForDomain(hostname) {
    if (!hostname) return [];
    const results = [];
    for (const note of this.cache.values()) {
      if (note.hostname === hostname) {
        results.push(note);
      }
    }
    return results.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  // Lista todas as notas com filtros e pesquisa
  getAllNotes(filter = {}) {
    const list = Array.from(this.cache.values());
    let filtered = list;

    if (filter.query) {
      const q = filter.query.toLowerCase().trim();
      filtered = filtered.filter(
        (n) =>
          (n.title && n.title.toLowerCase().includes(q)) ||
          (n.content && n.content.toLowerCase().includes(q)) ||
          (n.hostname && n.hostname.toLowerCase().includes(q)) ||
          (n.tags && n.tags.some((t) => t.toLowerCase().includes(q)))
      );
    }

    if (filter.type && filter.type !== 'all') {
      filtered = filtered.filter((n) => n.type === filter.type);
    }

    if (filter.domain) {
      filtered = filtered.filter((n) => n.hostname === filter.domain);
    }

    return filtered.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  // Salva e recupera rascunho rápido (scratchpad)
  async saveScratchpad(content) {
    this.scratchpad = content;
    this.scratchpadUpdatedAt = Date.now();

    if (this.isChromeStorageAvailable) {
      await this._storageSet(chrome.storage.local, {
        [SCRATCHPAD_KEY]: content,
        [SCRATCHPAD_META_KEY]: { updatedAt: this.scratchpadUpdatedAt }
      });
      if (chrome.storage.sync) {
        try {
          await this._writeItemToChromeSync(
            SCRATCHPAD_KEY,
            `${SYNC_CHUNK_PREFIX}scratchpad_`,
            { content, updatedAt: this.scratchpadUpdatedAt }
          );
          this._recordNativeSyncResult(true);
        } catch (e) {
          this._recordNativeSyncResult(false, e);
          console.warn('Alerta chrome.storage.sync (scratchpad):', e.message);
        }
      }
    }

    this.scheduleAutoCloudSync();
    this.notifyListeners('scratchpad_saved', content);
  }

  getScratchpad() {
    return this.scratchpad || '';
  }

  // Configurações
  async saveConfig(newConfig) {
    this.config = { ...this.config, ...newConfig };
    if (this.isChromeStorageAvailable) {
      await this._storageSet(chrome.storage.local, { [CONFIG_KEY]: this.config });

      // Sincroniza apenas campos portáteis no chrome.storage.sync (sem tokens temporários)
      if (chrome.storage.sync) {
        try {
          const portableCfg = {
            theme: this.config.theme,
            language: this.config.language,
            paperStyle: this.config.paperStyle,
            autoGoogleDriveSync: this.config.autoGoogleDriveSync,
            googleDriveClientId: this.config.googleDriveClientId,
            googleDriveFileId: this.config.googleDriveFileId,
            autoGistSync: this.config.autoGistSync,
            gistId: this.config.gistId
          };
          await this._storageSet(chrome.storage.sync, { [CONFIG_SYNC_KEY]: portableCfg });
        } catch (e) {
          console.warn('Não foi possível sincronizar preferências no chrome.storage.sync:', e.message);
        }
      }
    }
    this.notifyListeners('config_changed', this.config);
    return this.config;
  }

  getConfig() {
    return { ...this.config };
  }

  // ==========================================
  // SINCRONIZAÇÃO EM NUVEM EXTERNA (GITHUB GIST)
  // 100% Gratuita, Ilimitada e Sem Servidor de Terceiros
  // ==========================================

  async syncWithGist(tokenOverride = null, gistIdOverride = null) {
    if (this._gistSyncInFlight) {
      return this._gistSyncInFlight;
    }
    this._gistSyncInFlight = this._executeSyncWithGist(tokenOverride, gistIdOverride).finally(() => {
      this._gistSyncInFlight = null;
    });
    return this._gistSyncInFlight;
  }

  async _executeSyncWithGist(tokenOverride = null, gistIdOverride = null) {
    const token = tokenOverride || this.config.gistToken;
    let gistId = gistIdOverride || this.config.gistId;

    if (!token) {
      throw new Error('Token do GitHub não configurado.');
    }

    const fileName = GIST_BACKUP_FILENAME;
    let remoteData = null;

    // Se ainda não temos gistId (ex: após reinstalação), busca Gist existente do MyNoteBlocks
    if (!gistId) {
      try {
        const listRes = await fetch('https://api.github.com/gists?per_page=30', {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github.v3+json'
          }
        });
        if (listRes.ok) {
          const gists = await listRes.json();
          const matched = Array.isArray(gists)
            ? gists.find((g) => g && g.files && (g.files[fileName] || g.files['mynoteblocks_backup.json']))
            : null;
          if (matched) {
            gistId = matched.id;
          }
        }
      } catch (err) {
        console.warn('Erro ao listar Gists existentes:', err);
      }
    }

    if (gistId) {
      try {
        const getRes = await fetch(`https://api.github.com/gists/${gistId}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github.v3+json'
          }
        });

        if (getRes.ok) {
          const existingGist = await getRes.json();
          if (existingGist.files && existingGist.files[fileName]) {
            try {
              remoteData = JSON.parse(existingGist.files[fileName].content);
            } catch (e) {}
          }
        }
      } catch (err) {
        console.warn('Erro ao consultar Gist remoto:', err);
      }
    }

    await this._mergeRemotePayload(remoteData);

    const updatedPayload = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      notesCount: this.cache.size,
      scratchpad: this.scratchpad,
      scratchpadUpdatedAt: this.scratchpadUpdatedAt,
      deletedNotes: this.deletedNotes,
      notes: Array.from(this.cache.values())
    };

    const gistBody = {
      description: 'MyNoteBlocks - Backup Automático em Nuvem (Privado)',
      public: false,
      files: {
        [fileName]: {
          content: JSON.stringify(updatedPayload, null, 2)
        }
      }
    };

    let finalRes;
    if (gistId) {
      finalRes = await fetch(`https://api.github.com/gists/${gistId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github.v3+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(gistBody)
      });
    } else {
      finalRes = await fetch('https://api.github.com/gists', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github.v3+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(gistBody)
      });
    }

    if (!finalRes.ok) {
      const errText = await finalRes.text();
      this.lastSyncStatus.gist = { ok: false, error: errText, lastSyncTime: this.lastSyncStatus.gist.lastSyncTime };
      throw new Error(`Falha na API do GitHub (${finalRes.status}): ${errText}`);
    }

    const gistResult = await finalRes.json();
    gistId = gistResult.id;

    await this.saveConfig({
      gistId: gistId,
      lastGistSyncTime: Date.now()
    });

    this.lastSyncStatus.gist = { ok: true, error: null, lastSyncTime: Date.now() };
    this.notifyListeners('gist_sync_completed', { gistId, notesCount: this.cache.size });

    return {
      success: true,
      gistId: gistId,
      url: gistResult.html_url,
      totalNotes: this.cache.size
    };
  }

  hasOfficialGitHubOAuth() {
    return Boolean(GITHUB_OAUTH_CLIENT_ID && !GITHUB_OAUTH_CLIENT_ID.includes('COLE_AQUI'));
  }

  _getGitHubClientId(clientIdOverride = null) {
    return (
      (clientIdOverride && String(clientIdOverride).trim()) ||
      (this.config.githubClientId && String(this.config.githubClientId).trim()) ||
      (this.hasOfficialGitHubOAuth() ? GITHUB_OAUTH_CLIENT_ID : '')
    );
  }

  async requestGitHubDeviceCode(clientIdOverride = null) {
    const clientId = this._getGitHubClientId(clientIdOverride);
    if (!clientId) {
      throw new Error('GitHub OAuth Client ID não configurado.');
    }

    const res = await fetch('https://github.com/login/device/code', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: `client_id=${encodeURIComponent(clientId)}&scope=gist`
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Erro ao iniciar login no GitHub (${res.status}): ${errText}`);
    }

    const data = await res.json();
    if (data.error || !data.device_code || !data.user_code) {
      throw new Error(data.error_description || data.error || 'Resposta inválida do GitHub Device Flow.');
    }

    return data;
  }

  async pollGitHubDeviceToken(deviceCode, intervalSec = 5, clientIdOverride = null, { signal = null, maxAttempts = 60 } = {}) {
    const clientId = this._getGitHubClientId(clientIdOverride);
    if (!clientId) {
      throw new Error('GitHub OAuth Client ID não configurado.');
    }

    let waitMs = Math.max(5, Number(intervalSec) || 5) * 1000;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (signal && signal.aborted) {
        throw new Error('Autorização do GitHub cancelada.');
      }

      await new Promise((resolve) => setTimeout(resolve, waitMs));

      if (signal && signal.aborted) {
        throw new Error('Autorização do GitHub cancelada.');
      }

      const res = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body:
          `client_id=${encodeURIComponent(clientId)}` +
          `&device_code=${encodeURIComponent(deviceCode)}` +
          '&grant_type=urn:ietf:params:oauth:grant-type:device_code'
      });

      if (!res.ok) {
        throw new Error(`Erro ao verificar autorização do GitHub (${res.status}).`);
      }

      const data = await res.json();
      if (data.access_token) {
        let username = '';
        try {
          const userRes = await fetch('https://api.github.com/user', {
            headers: {
              Authorization: `Bearer ${data.access_token}`,
              Accept: 'application/vnd.github.v3+json'
            }
          });
          if (userRes.ok) {
            const userJson = await userRes.json();
            username = userJson.login || '';
          }
        } catch (e) {}

        await this.saveConfig({
          gistToken: data.access_token,
          autoGistSync: true,
          githubUsername: username
        });
        const syncRes = await this.syncWithGist(data.access_token);
        return { ...syncRes, token: data.access_token, username };
      }

      if (data.error === 'authorization_pending') {
        continue;
      }
      if (data.error === 'slow_down') {
        waitMs += 5000;
        continue;
      }
      if (data.error === 'expired_token') {
        throw new Error('O código do GitHub expirou. Clique em Conectar novamente.');
      }
      if (data.error === 'access_denied') {
        throw new Error('Autorização negada no GitHub.');
      }
      throw new Error(data.error_description || data.error || 'Falha na autenticação com GitHub.');
    }

    throw new Error('Tempo limite aguardando autorização no GitHub.');
  }

  async disconnectGitHub() {
    await this.saveConfig({
      gistToken: '',
      autoGistSync: false,
      githubUsername: ''
    });
    this.lastSyncStatus.gist = { ok: true, error: null, lastSyncTime: 0 };
    this.notifyListeners('gist_disconnected', {});
  }

  // Mescla payload remoto (Google Drive ou Gist) com cache local e tombstones
  async _mergeRemotePayload(remoteData) {
    if (!remoteData || typeof remoteData !== 'object') return;

    if (remoteData.deletedNotes && typeof remoteData.deletedNotes === 'object') {
      let deletedChanged = false;
      for (const [id, ts] of Object.entries(remoteData.deletedNotes)) {
        if (!this.deletedNotes[id] || ts > this.deletedNotes[id]) {
          this.deletedNotes[id] = ts;
          deletedChanged = true;
        }
      }
      this._pruneOldTombstones();
      if (deletedChanged && this.isChromeStorageAvailable) {
        await this._storageSet(chrome.storage.local, { [DELETED_KEY]: this.deletedNotes });
      }
    }

    if (Array.isArray(remoteData.notes)) {
      for (const remoteNote of remoteData.notes) {
        if (!remoteNote || !remoteNote.id) continue;
        const deletedAt = this.deletedNotes[remoteNote.id] || 0;
        if (deletedAt > (remoteNote.updatedAt || 0)) {
          continue;
        }

        const local = this.cache.get(remoteNote.id);
        if (!local || (remoteNote.updatedAt || 0) > (local.updatedAt || 0)) {
          this.cache.set(remoteNote.id, remoteNote);
          if (this.isChromeStorageAvailable) {
            await this._storageSet(chrome.storage.local, { [SYNC_PREFIX + remoteNote.id]: remoteNote });
            if (chrome.storage.sync) {
              try {
                await this._writeItemToChromeSync(
                  SYNC_PREFIX + remoteNote.id,
                  `${SYNC_CHUNK_PREFIX}${remoteNote.id}_`,
                  { ...remoteNote, synced: true }
                );
              } catch (e) {}
            }
          }
        }
      }
    }

    // Remove notas locais deletadas remotamente
    for (const [noteId, localNote] of Array.from(this.cache.entries())) {
      const deletedAt = this.deletedNotes[noteId] || 0;
      if (deletedAt > (localNote.updatedAt || 0)) {
        this.cache.delete(noteId);
        if (this.isChromeStorageAvailable) {
          await this._storageRemove(chrome.storage.local, SYNC_PREFIX + noteId);
          if (chrome.storage.sync) {
            try {
              await this._removeItemFromChromeSync(SYNC_PREFIX + noteId, `${SYNC_CHUNK_PREFIX}${noteId}_`);
            } catch (e) {}
          }
        }
      }
    }

    // Mescla scratchpad com timestamp
    if (remoteData.scratchpad !== undefined) {
      const remoteScratchTs = remoteData.scratchpadUpdatedAt || (remoteData.scratchpad ? 1 : 0);
      if (remoteData.scratchpad && (!this.scratchpad || remoteScratchTs > this.scratchpadUpdatedAt)) {
        this.scratchpad = remoteData.scratchpad;
        this.scratchpadUpdatedAt = remoteScratchTs;
        if (this.isChromeStorageAvailable) {
          await this._storageSet(chrome.storage.local, {
            [SCRATCHPAD_KEY]: this.scratchpad,
            [SCRATCHPAD_META_KEY]: { updatedAt: this.scratchpadUpdatedAt }
          });
        }
      }
    }
  }

  // ==========================================
  // SINCRONIZAÇÃO COM GOOGLE DRIVE (API OFICIAL)
  // Suporta chrome.identity.getAuthToken (Chrome) e launchWebAuthFlow (Edge/Brave/Unpacked)
  // ==========================================

  _getManifestOAuth2ClientId() {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest) {
      const manifest = chrome.runtime.getManifest();
      const cid = manifest && manifest.oauth2 && manifest.oauth2.client_id;
      if (cid && !cid.startsWith('SEU_') && cid.includes('.apps.googleusercontent.com')) {
        return cid;
      }
    }
    return '';
  }

  hasOfficialManifestOAuth() {
    return Boolean(this._getManifestOAuth2ClientId());
  }

  getGoogleDriveRedirectUrl() {
    if (typeof chrome !== 'undefined' && chrome.identity && chrome.identity.getRedirectURL) {
      return chrome.identity.getRedirectURL();
    }
    return '';
  }

  isGoogleDriveConfigured() {
    return Boolean(
      this.config.googleDriveClientId ||
      this._getManifestOAuth2ClientId() ||
      this.config.googleDriveToken
    );
  }

  async _getTokenViaChromeIdentity(interactive) {
    return new Promise((resolve, reject) => {
      chrome.identity.getAuthToken({ interactive }, (token) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message || 'Falha na autenticação com Google Drive.'));
        } else if (!token) {
          reject(new Error('Token OAuth2 não retornado pelo navegador.'));
        } else {
          resolve({ token, expiresIn: 3500 });
        }
      });
    });
  }

  async _getTokenViaWebAuthFlow(clientId, interactive) {
    if (!chrome.identity || !chrome.identity.launchWebAuthFlow) {
      throw new Error('chrome.identity.launchWebAuthFlow não disponível neste navegador.');
    }
    const redirectUri = this.getGoogleDriveRedirectUrl();
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'token',
      redirect_uri: redirectUri,
      scope: DRIVE_SCOPE,
      include_granted_scopes: 'true',
      prompt: interactive ? 'select_account' : 'none'
    });

    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;

    return new Promise((resolve, reject) => {
      chrome.identity.launchWebAuthFlow({ url: authUrl, interactive }, (responseUrl) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message || 'Autenticação cancelada ou bloqueada.'));
          return;
        }
        if (!responseUrl) {
          reject(new Error('Nenhuma resposta recebida do fluxo OAuth2.'));
          return;
        }

        const hashIndex = responseUrl.indexOf('#');
        const hashPart = hashIndex >= 0 ? responseUrl.slice(hashIndex + 1) : '';
        const hashParams = new URLSearchParams(hashPart);
        const error = hashParams.get('error');
        if (error) {
          reject(new Error(`Erro OAuth2 do Google: ${error}`));
          return;
        }

        const accessToken = hashParams.get('access_token');
        const expiresIn = Number(hashParams.get('expires_in') || 3600);
        if (!accessToken) {
          reject(new Error('Access token não encontrado na resposta do Google.'));
          return;
        }

        resolve({ token: accessToken, expiresIn });
      });
    });
  }

  async _invalidateCachedGoogleToken(token) {
    if (!token) return;
    if (typeof chrome !== 'undefined' && chrome.identity && chrome.identity.removeCachedAuthToken) {
      await new Promise((resolve) => {
        chrome.identity.removeCachedAuthToken({ token }, () => resolve());
      });
    }
    await this.saveConfig({
      googleDriveToken: '',
      googleDriveTokenExpiresAt: 0
    });
  }

  async getGoogleDriveAuthToken(interactive = true) {
    if (typeof chrome === 'undefined' || !chrome.identity) {
      throw new Error('chrome.identity API não disponível neste ambiente.');
    }

    const customClientId = (this.config.googleDriveClientId || '').trim();
    const manifestClientId = this._getManifestOAuth2ClientId();

    let authResult = null;

    // 1. Se há Client ID customizado configurado nas Opções, prioriza launchWebAuthFlow (funciona em Chrome, Edge, Brave e unpacked)
    if (customClientId) {
      authResult = await this._getTokenViaWebAuthFlow(customClientId, interactive);
    } else if (manifestClientId && chrome.identity.getAuthToken) {
      // 2. Tenta fluxo nativo do Chrome via manifest.oauth2
      try {
        authResult = await this._getTokenViaChromeIdentity(interactive);
      } catch (err) {
        // Fallback para launchWebAuthFlow caso navegador (Edge/Brave) não suporte getAuthToken
        if (chrome.identity.launchWebAuthFlow) {
          authResult = await this._getTokenViaWebAuthFlow(manifestClientId, interactive);
        } else {
          throw err;
        }
      }
    } else {
      throw new Error(
        'Google OAuth Client ID não configurado. Informe seu Client ID nas configurações do Google Drive ou no manifest.json.'
      );
    }

    const expiresAt = Date.now() + Math.max(60, (authResult.expiresIn || 3600) - 60) * 1000;
    await this.saveConfig({
      googleDriveToken: authResult.token,
      googleDriveTokenExpiresAt: expiresAt
    });

    return authResult.token;
  }

  async _ensureValidGoogleDriveToken(interactive = false) {
    const token = this.config.googleDriveToken;
    const expiresAt = this.config.googleDriveTokenExpiresAt || 0;

    // Se temos token válido em memória/config (e ainda não expirou)
    if (token && (!expiresAt || Date.now() < expiresAt)) {
      return token;
    }

    // Token expirado ou ausente -> tenta renovar silenciosamente
    if (token) {
      await this._invalidateCachedGoogleToken(token);
    }
    return this.getGoogleDriveAuthToken(interactive);
  }

  async disconnectGoogleDrive() {
    const token = this.config.googleDriveToken;
    if (token && typeof chrome !== 'undefined' && chrome.identity && chrome.identity.removeCachedAuthToken) {
      await new Promise((resolve) => {
        chrome.identity.removeCachedAuthToken({ token }, () => resolve());
      });
    }
    await this.saveConfig({
      googleDriveToken: '',
      googleDriveTokenExpiresAt: 0,
      googleDriveFileId: '',
      autoGoogleDriveSync: false
    });
    this.lastSyncStatus.drive = { ok: true, error: null, lastSyncTime: 0 };
  }

  async syncWithGoogleDrive(optionsOrToken = null) {
    if (this._gdriveSyncInFlight) {
      return this._gdriveSyncInFlight;
    }

    const opts = typeof optionsOrToken === 'string'
      ? { tokenOverride: optionsOrToken, interactive: false }
      : (optionsOrToken || {});

    this._gdriveSyncInFlight = this._executeSyncWithGoogleDrive(opts).finally(() => {
      this._gdriveSyncInFlight = null;
    });
    return this._gdriveSyncInFlight;
  }

  async _executeSyncWithGoogleDrive({ tokenOverride = null, interactive = false, _retriedAuth = false } = {}) {
    let token = tokenOverride;
    if (!token) {
      token = await this._ensureValidGoogleDriveToken(interactive);
    }
    if (!token) {
      throw new Error('Sessão do Google Drive não autenticada.');
    }

    const fileName = 'mynoteblocks_backup.json';
    const headers = {
      Authorization: `Bearer ${token}`
    };

    let fileId = this.config.googleDriveFileId;

    // 1. Se não tivermos fileId, busca na pasta appDataFolder ordenado pelo mais recente
    if (!fileId) {
      const query = encodeURIComponent(`name = '${fileName}' and trashed = false`);
      const searchRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=appDataFolder&orderBy=modifiedTime desc&pageSize=10&fields=files(id,name,modifiedTime)`,
        { headers }
      );
      if (searchRes.status === 401 && !_retriedAuth && !tokenOverride) {
        await this._invalidateCachedGoogleToken(token);
        return this._executeSyncWithGoogleDrive({ interactive, _retriedAuth: true });
      }
      if (!searchRes.ok) {
        const errText = await searchRes.text();
        throw new Error(`Erro ao consultar Google Drive (${searchRes.status}): ${errText}`);
      }
      const searchJson = await searchRes.json();
      if (searchJson.files && searchJson.files.length > 0) {
        fileId = searchJson.files[0].id;
      }
    }

    // 2. Se o arquivo existe no Drive, baixa o conteúdo para mesclagem inteligente
    let remoteData = null;
    if (fileId) {
      const getRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, { headers });
      if (getRes.status === 401 && !_retriedAuth && !tokenOverride) {
        await this._invalidateCachedGoogleToken(token);
        return this._executeSyncWithGoogleDrive({ interactive, _retriedAuth: true });
      }
      if (getRes.ok) {
        try {
          remoteData = await getRes.json();
        } catch (e) {
          console.warn('Conteúdo remoto do Drive não é JSON válido, será sobrescrito:', e);
        }
      } else if (getRes.status === 404) {
        fileId = null; // Arquivo foi apagado no Drive
      } else {
        const errText = await getRes.text();
        throw new Error(`Erro ao baixar backup do Drive (${getRes.status}): ${errText}`);
      }
    }

    await this._mergeRemotePayload(remoteData);

    // 3. Monta o payload atualizado com todas as notas e metadados
    const updatedPayload = {
      app: 'MyNoteBlocks',
      version: '1.0',
      exportedAt: new Date().toISOString(),
      notesCount: this.cache.size,
      scratchpad: this.scratchpad,
      scratchpadUpdatedAt: this.scratchpadUpdatedAt,
      deletedNotes: this.deletedNotes,
      notes: Array.from(this.cache.values())
    };
    const jsonContent = JSON.stringify(updatedPayload, null, 2);

    // 4. Salva ou atualiza no Google Drive
    if (fileId) {
      const patchRes = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8'
        },
        body: jsonContent
      });

      if (patchRes.status === 401 && !_retriedAuth && !tokenOverride) {
        await this._invalidateCachedGoogleToken(token);
        return this._executeSyncWithGoogleDrive({ interactive, _retriedAuth: true });
      }
      if (!patchRes.ok) {
        const errText = await patchRes.text();
        this.lastSyncStatus.drive = { ok: false, error: errText, lastSyncTime: this.lastSyncStatus.drive.lastSyncTime };
        throw new Error(`Falha ao atualizar no Google Drive (${patchRes.status}): ${errText}`);
      }
    } else {
      const boundary = `mynoteblocks_boundary_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const delimiter = `\r\n--${boundary}\r\n`;
      const closeDelimiter = `\r\n--${boundary}--`;

      const metadata = {
        name: fileName,
        mimeType: 'application/json',
        parents: ['appDataFolder']
      };

      const multipartRequestBody =
        delimiter +
        'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
        JSON.stringify(metadata) +
        delimiter +
        'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
        jsonContent +
        closeDelimiter;

      const postRes = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body: multipartRequestBody
      });

      if (postRes.status === 401 && !_retriedAuth && !tokenOverride) {
        await this._invalidateCachedGoogleToken(token);
        return this._executeSyncWithGoogleDrive({ interactive, _retriedAuth: true });
      }
      if (!postRes.ok) {
        const errText = await postRes.text();
        this.lastSyncStatus.drive = { ok: false, error: errText, lastSyncTime: this.lastSyncStatus.drive.lastSyncTime };
        throw new Error(`Falha ao criar arquivo no Google Drive (${postRes.status}): ${errText}`);
      }

      const postJson = await postRes.json();
      fileId = postJson.id;
    }

    const now = Date.now();
    await this.saveConfig({
      googleDriveToken: token,
      googleDriveFileId: fileId,
      lastGoogleDriveSyncTime: now
    });

    this.lastSyncStatus.drive = { ok: true, error: null, lastSyncTime: now };
    this.notifyListeners('gdrive_sync_completed', { fileId, notesCount: this.cache.size });

    return {
      success: true,
      fileId: fileId,
      totalNotes: this.cache.size
    };
  }

  // ==========================================
  // IMPORT / EXPORT MANUAL (BACKUP SEGURO)
  // ==========================================

  exportAsJSON() {
    const payload = {
      app: 'MyNoteBlocks',
      version: '1.0',
      exportedAt: new Date().toISOString(),
      notesCount: this.cache.size,
      scratchpad: this.scratchpad,
      notes: Array.from(this.cache.values())
    };
    return JSON.stringify(payload, null, 2);
  }

  exportAsMarkdown() {
    const notes = Array.from(this.cache.values());
    let md = `# 📝 MyNoteBlocks - Exportação de Notas\n`;
    md += `*Exportado em: ${new Date().toLocaleString('pt-BR')}*\n\n`;

    if (this.scratchpad) {
      md += `## 📌 Rascunho Rápido\n\n${this.scratchpad}\n\n---\n\n`;
    }

    const domains = {};
    for (const note of notes) {
      const dom = note.hostname || 'Sem Domínio';
      if (!domains[dom]) domains[dom] = [];
      domains[dom].push(note);
    }

    for (const [dom, domNotes] of Object.entries(domains)) {
      md += `## 🌐 Site: ${dom}\n\n`;
      for (const n of domNotes) {
        md += `### ${n.title || 'Sem título'}\n`;
        md += `- **Tipo**: ${n.type === 'domain' ? 'Anotação do Domínio' : 'Página Específica'}\n`;
        if (n.url) md += `- **URL**: [${n.url}](${n.url})\n`;
        md += `- **Data**: ${new Date(n.updatedAt || n.createdAt).toLocaleString('pt-BR')}\n`;
        if (n.tags && n.tags.length > 0) md += `- **Tags**: ${n.tags.map((t) => '`#' + t + '`').join(' ')}\n`;
        md += `\n${n.content || ''}\n\n---\n\n`;
      }
    }

    return md;
  }

  async importFromJSON(jsonString) {
    try {
      const data = JSON.parse(jsonString);
      if (!data || !Array.isArray(data.notes)) {
        throw new Error('Arquivo JSON inválido ou formato não reconhecido.');
      }

      let importedCount = 0;
      for (const note of data.notes) {
        if (!note.id || !note.content) continue;
        const existing = this.cache.get(note.id);
        if (!existing || (note.updatedAt || 0) >= (existing.updatedAt || 0)) {
          this.cache.set(note.id, note);
          if (this.isChromeStorageAvailable) {
            await this._storageSet(chrome.storage.local, { [SYNC_PREFIX + note.id]: note });
            if (chrome.storage.sync) {
              try {
                await this._writeItemToChromeSync(
                  SYNC_PREFIX + note.id,
                  `${SYNC_CHUNK_PREFIX}${note.id}_`,
                  { ...note, synced: true }
                );
              } catch (e) {}
            }
          }
          importedCount++;
        }
      }

      if (data.scratchpad && !this.scratchpad) {
        await this.saveScratchpad(data.scratchpad);
      }

      this.notifyListeners('import_completed', { importedCount });
      return { success: true, count: importedCount };
    } catch (err) {
      throw new Error(`Falha ao importar: ${err.message}`);
    }
  }

  // Mede uso de armazenamento
  async getStorageStats() {
    if (!this.isChromeStorageAvailable) {
      return { localBytes: 0, syncBytes: 0, notesCount: this.cache.size };
    }

    const localBytes = await new Promise((res) => {
      if (chrome.storage.local.getBytesInUse) {
        chrome.storage.local.getBytesInUse(null, res);
      } else {
        res(0);
      }
    });

    const syncBytes = await new Promise((res) => {
      if (chrome.storage.sync && chrome.storage.sync.getBytesInUse) {
        chrome.storage.sync.getBytesInUse(null, res);
      } else {
        res(0);
      }
    });

    return {
      localBytes: localBytes || 0,
      syncBytes: syncBytes || 0,
      syncQuota: 102400, // 100 KB
      notesCount: this.cache.size,
      scratchpadSize: this.scratchpad.length
    };
  }

  loadFallback() {
    // Ambiente Node.js ou sem extensão carregada
    return true;
  }

  dispose() {
    if (this._autoCloudSyncTimer) {
      clearTimeout(this._autoCloudSyncTimer);
      this._autoCloudSyncTimer = null;
    }
  }
}

// Exportação para módulos ES ou escopo global
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { WebNotesService };
} else {
  globalThis.WebNotesService = WebNotesService;
}
