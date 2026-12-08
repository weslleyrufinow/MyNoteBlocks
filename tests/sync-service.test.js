const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { WebNotesService } = require('../sync-service.js');

function createStorageArea({ maxItemBytes = Infinity, maxTotalBytes = Infinity } = {}) {
  const store = new Map();

  function calcItemBytes(k, v) {
    return Buffer.byteLength(k, 'utf8') + Buffer.byteLength(JSON.stringify(v), 'utf8');
  }

  function calcTotalBytes() {
    let total = 0;
    for (const [k, v] of store.entries()) {
      total += calcItemBytes(k, v);
    }
    return total;
  }

  return {
    _store: store,
    get(keys, cb) {
      const result = {};
      if (keys === null || keys === undefined) {
        for (const [k, v] of store.entries()) {
          result[k] = structuredClone(v);
        }
      } else if (typeof keys === 'string') {
        if (store.has(keys)) result[keys] = structuredClone(store.get(keys));
      } else if (Array.isArray(keys)) {
        for (const k of keys) {
          if (store.has(k)) result[k] = structuredClone(store.get(k));
        }
      }
      cb(result);
    },
    set(items, cb) {
      for (const [k, v] of Object.entries(items)) {
        const itemSize = calcItemBytes(k, v);
        if (itemSize > maxItemBytes) {
          global.chrome.runtime.lastError = { message: `QUOTA_BYTES_PER_ITEM quota exceeded (${itemSize} > ${maxItemBytes})` };
          cb();
          global.chrome.runtime.lastError = null;
          return;
        }
      }

      const snapshot = new Map(store);
      for (const [k, v] of Object.entries(items)) {
        snapshot.set(k, structuredClone(v));
      }

      let nextTotal = 0;
      for (const [k, v] of snapshot.entries()) {
        nextTotal += calcItemBytes(k, v);
      }

      if (nextTotal > maxTotalBytes) {
        global.chrome.runtime.lastError = { message: `QUOTA_BYTES quota exceeded (${nextTotal} > ${maxTotalBytes})` };
        cb();
        global.chrome.runtime.lastError = null;
        return;
      }

      for (const [k, v] of Object.entries(items)) {
        store.set(k, structuredClone(v));
      }
      global.chrome.runtime.lastError = null;
      cb();
    },
    remove(keys, cb) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        store.delete(k);
      }
      global.chrome.runtime.lastError = null;
      cb();
    },
    getBytesInUse(_keys, cb) {
      cb(calcTotalBytes());
    }
  };
}

function setupChromeMock({ syncStore = null, manifestOAuthClientId = null } = {}) {
  const local = createStorageArea();
  const sync = syncStore || createStorageArea({ maxItemBytes: 8192, maxTotalBytes: 102400 });

  global.chrome = {
    runtime: {
      lastError: null,
      getManifest: () => ({
        oauth2: manifestOAuthClientId
          ? { client_id: manifestOAuthClientId, scopes: ['https://www.googleapis.com/auth/drive.appdata'] }
          : { client_id: 'SEU_CLIENT_ID_GOOGLE.apps.googleusercontent.com', scopes: ['https://www.googleapis.com/auth/drive.appdata'] }
      })
    },
    storage: {
      local,
      sync
    },
    identity: {
      getRedirectURL: () => 'https://abcdefghijklmnop.chromiumapp.org/',
      getAuthToken: (_opts, cb) => cb('mock_chrome_token'),
      removeCachedAuthToken: (_opts, cb) => cb(),
      launchWebAuthFlow: ({ url }, cb) => {
        const parsed = new URL(url);
        const redirect = parsed.searchParams.get('redirect_uri');
        cb(`${redirect}#access_token=mock_web_token&expires_in=3600`);
      }
    }
  };

  return { local, sync };
}

describe('MyNoteBlocks - Sincronização Nativa (chrome.storage.sync)', () => {
  afterEach(() => {
    delete global.chrome;
    delete global.fetch;
  });

  it('deve fatiar (chunking) notas maiores que 8 KB e restaurar integralmente em um PC novo', async () => {
    const sharedSync = createStorageArea({ maxItemBytes: 8192, maxTotalBytes: 102400 });

    // PC 1: cria nota grande (14 KB) e scratchpad e salva config
    setupChromeMock({ syncStore: sharedSync });
    const pc1 = new WebNotesService();
    await pc1.init({ skipCloudPull: true });

    const bigContent = 'Anotação extensa de servidor e firewall:\n' + 'X'.repeat(14000);
    await pc1.saveNote({
      type: 'domain',
      targetKey: 'domain:gateway.local',
      hostname: 'gateway.local',
      title: 'Notas de gateway.local',
      content: bigContent
    });
    await pc1.saveScratchpad('Rascunho importante pós-formatação');
    await pc1.saveConfig({
      googleDriveClientId: '12345-abc.apps.googleusercontent.com',
      autoGoogleDriveSync: true
    });
    pc1.dispose();

    assert.equal(pc1.lastSyncStatus.native.ok, true);
    assert.ok(sharedSync._store.size > 2, 'Nota grande deveria ter sido dividida em chunks no storage.sync');

    // PC 2 (storage local completamente zerado após formatar o PC!)
    setupChromeMock({ syncStore: sharedSync });
    const pc2 = new WebNotesService();
    await pc2.init({ skipCloudPull: true });

    const restored = pc2.getNoteForContext('domain', 'domain:gateway.local');
    assert.ok(restored, 'Nota grande deve ser restaurada no PC 2');
    assert.equal(restored.content, bigContent);
    assert.equal(pc2.getScratchpad(), 'Rascunho importante pós-formatação');
    assert.equal(pc2.getConfig().googleDriveClientId, '12345-abc.apps.googleusercontent.com');
    assert.equal(pc2.getConfig().autoGoogleDriveSync, true);
  });

  it('deve sinalizar quotaExceeded quando chrome.storage.sync atingir 100 KB sem falso Nuvem OK', async () => {
    const tinySync = createStorageArea({ maxItemBytes: 8192, maxTotalBytes: 1000 });
    setupChromeMock({ syncStore: tinySync });

    const service = new WebNotesService();
    await service.init({ skipCloudPull: true });

    await service.saveNote({
      type: 'domain',
      targetKey: 'domain:teste.com',
      hostname: 'teste.com',
      title: 'Nota Teste',
      content: 'Y'.repeat(1200)
    });

    assert.equal(service.lastSyncStatus.native.ok, false);
    assert.equal(service.lastSyncStatus.native.quotaExceeded, true);
  });

  it('não deve ressuscitar nota deletada após sincronização', async () => {
    const sharedSync = createStorageArea({ maxItemBytes: 8192, maxTotalBytes: 102400 });
    setupChromeMock({ syncStore: sharedSync });

    const pc1 = new WebNotesService();
    await pc1.init({ skipCloudPull: true });
    const saved = await pc1.saveNote({
      type: 'domain',
      targetKey: 'domain:apagar.com',
      hostname: 'apagar.com',
      title: 'Temporária',
      content: 'Conteúdo'
    });

    // Deleta a nota no PC 1
    await pc1.deleteNote(saved.id);
    assert.equal(pc1.getAllNotes().length, 0);

    // PC 2 sincroniza e não deve receber a nota deletada
    setupChromeMock({ syncStore: sharedSync });
    const pc2 = new WebNotesService();
    await pc2.init({ skipCloudPull: true });
    assert.equal(pc2.getAllNotes().length, 0);
  });
});

describe('MyNoteBlocks - Sincronização com Google Drive', () => {
  afterEach(() => {
    delete global.chrome;
    delete global.fetch;
  });

  it('deve autenticar via launchWebAuthFlow quando googleDriveClientId estiver configurado e sincronizar com appDataFolder', async () => {
    setupChromeMock();
    const service = new WebNotesService();
    await service.init({ skipCloudPull: true });
    await service.saveConfig({ googleDriveClientId: '9999-meuapp.apps.googleusercontent.com' });

    await service.saveNote({
      type: 'domain',
      targetKey: 'domain:drive.teste',
      hostname: 'drive.teste',
      title: 'Drive Nota',
      content: 'Salvo no Drive'
    });

    const fetchCalls = [];
    let storedDriveFile = null;

    global.fetch = async (url, opts = {}) => {
      fetchCalls.push({ url, method: opts.method || 'GET', headers: opts.headers });

      if (url.includes('/drive/v3/files?') && (!opts.method || opts.method === 'GET')) {
        assert.ok(url.includes('spaces=appDataFolder'), 'Deve buscar apenas em spaces=appDataFolder');
        return {
          ok: true,
          status: 200,
          json: async () => ({ files: storedDriveFile ? [{ id: 'file_123', name: 'mynoteblocks_backup.json' }] : [] })
        };
      }

      if (url.includes('/upload/drive/v3/files?uploadType=multipart') && opts.method === 'POST') {
        storedDriveFile = opts.body;
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 'file_123' })
        };
      }

      throw new Error(`Fetch inesperado: ${url}`);
    };

    const token = await service.getGoogleDriveAuthToken(true);
    assert.equal(token, 'mock_web_token');

    const res = await service.syncWithGoogleDrive();
    assert.equal(res.success, true);
    assert.equal(res.fileId, 'file_123');
    assert.equal(res.totalNotes, 1);
    assert.ok(storedDriveFile.includes('Salvo no Drive'));
  });

  it('deve renovar token expirado automaticamente ao receber 401 do Google Drive', async () => {
    setupChromeMock();
    const service = new WebNotesService();
    await service.init({ skipCloudPull: true });
    await service.saveConfig({
      googleDriveClientId: '9999-meuapp.apps.googleusercontent.com',
      googleDriveToken: 'expired_token',
      googleDriveTokenExpiresAt: Date.now() + 60000,
      googleDriveFileId: 'file_existing'
    });

    let attempts = 0;
    global.fetch = async (url, opts = {}) => {
      attempts++;
      const auth = opts.headers && opts.headers.Authorization;

      if (auth === 'Bearer expired_token') {
        return { ok: false, status: 401, text: async () => 'Invalid Credentials' };
      }

      if (url.includes('file_existing?alt=media')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            notes: [
              {
                id: 'note_remote_1',
                type: 'domain',
                targetKey: 'domain:remoto.com',
                hostname: 'remoto.com',
                title: 'Nota do Drive',
                content: 'Recuperada após formatar!',
                updatedAt: Date.now()
              }
            ],
            scratchpad: 'Scratchpad do Drive',
            scratchpadUpdatedAt: Date.now()
          })
        };
      }

      if (url.includes('upload/drive/v3/files/file_existing?uploadType=media') && opts.method === 'PATCH') {
        return { ok: true, status: 200, json: async () => ({ id: 'file_existing' }) };
      }

      throw new Error(`Fetch inesperado: ${url}`);
    };

    const res = await service.syncWithGoogleDrive({ interactive: false });
    assert.equal(res.success, true);
    assert.equal(res.totalNotes, 1);
    assert.equal(service.getNoteForContext('domain', 'domain:remoto.com').content, 'Recuperada após formatar!');
    assert.equal(service.getScratchpad(), 'Scratchpad do Drive');
    assert.equal(service.getConfig().googleDriveToken, 'mock_web_token');
    assert.ok(attempts >= 3);
  });

  it('deve evitar criação duplicada de arquivos no Drive com chamadas simultâneas (mutex)', async () => {
    setupChromeMock();
    const service = new WebNotesService();
    await service.init({ skipCloudPull: true });
    await service.saveConfig({
      googleDriveClientId: '9999-meuapp.apps.googleusercontent.com',
      googleDriveToken: 'valid_token',
      googleDriveTokenExpiresAt: Date.now() + 600000
    });

    let postCount = 0;
    global.fetch = async (url, opts = {}) => {
      if (url.includes('/drive/v3/files?') && (!opts.method || opts.method === 'GET')) {
        await new Promise((r) => setTimeout(r, 20));
        return { ok: true, status: 200, json: async () => ({ files: [] }) };
      }
      if (opts.method === 'POST') {
        postCount++;
        return { ok: true, status: 200, json: async () => ({ id: 'file_single' }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const [r1, r2] = await Promise.all([
      service.syncWithGoogleDrive(),
      service.syncWithGoogleDrive()
    ]);

    assert.equal(postCount, 1);
    assert.equal(r1.fileId, 'file_single');
    assert.equal(r2.fileId, 'file_single');
  });

  it('hasOfficialManifestOAuth deve retornar false para placeholder e true para client_id real', () => {
    setupChromeMock();
    const s1 = new WebNotesService();
    assert.equal(s1.hasOfficialManifestOAuth(), false);

    setupChromeMock({ manifestOAuthClientId: '123456-oficial.apps.googleusercontent.com' });
    const s2 = new WebNotesService();
    assert.equal(s2.hasOfficialManifestOAuth(), true);
  });
});

describe('MyNoteBlocks - Proteção de Backup & GitHub Device Flow', () => {
  it('getBackupProtectionStatus deve retornar browser_only sem backup persistente e protected com pasta/nuvem', async () => {
    setupChromeMock();
    const service = new WebNotesService();
    await service.init();

    const s1 = service.getBackupProtectionStatus();
    assert.equal(s1.isProtected, false);
    assert.equal(s1.level, 'browser_only');

    await service.saveConfig({ localBackupEnabled: true, localBackupFolderName: 'MyNoteBlocks' });
    const s2 = service.getBackupProtectionStatus();
    assert.equal(s2.isProtected, true);
    assert.equal(s2.level, 'protected');
    assert.ok(s2.providers.includes('local_folder'));
  });

  it('deve autenticar via GitHub Device Flow e restaurar Gist existente em instalação limpa', async () => {
    setupChromeMock();
    const service = new WebNotesService();
    await service.init();

    const restoredPayload = {
      version: '1.0',
      notes: [
        { id: 'note_gh_1', type: 'domain', targetKey: 'domain:github.com', content: 'Nota do GitHub', updatedAt: Date.now() }
      ]
    };

    let pollCount = 0;
    global.fetch = async (url, opts = {}) => {
      if (url === 'https://github.com/login/device/code') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            device_code: 'dev_123',
            user_code: 'ABCD-1234',
            verification_uri: 'https://github.com/login/device',
            interval: 0.01
          })
        };
      }
      if (url === 'https://github.com/login/oauth/access_token') {
        pollCount++;
        if (pollCount === 1) {
          return { ok: true, status: 200, json: async () => ({ error: 'authorization_pending' }) };
        }
        return { ok: true, status: 200, json: async () => ({ access_token: 'gho_device_token' }) };
      }
      if (url === 'https://api.github.com/user') {
        return { ok: true, status: 200, json: async () => ({ login: 'weslley' }) };
      }
      if (url.startsWith('https://api.github.com/gists?')) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ id: 'gist_existente_1', files: { 'webnotes_sync_backup.json': {} } }]
        };
      }
      if (url === 'https://api.github.com/gists/gist_existente_1' && (!opts.method || opts.method === 'GET')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'gist_existente_1',
            files: { 'webnotes_sync_backup.json': { content: JSON.stringify(restoredPayload) } }
          })
        };
      }
      if (url === 'https://api.github.com/gists/gist_existente_1' && opts.method === 'PATCH') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 'gist_existente_1', html_url: 'https://gist.github.com/gist_existente_1' })
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const device = await service.requestGitHubDeviceCode('Ov23liTestClient');
    assert.equal(device.user_code, 'ABCD-1234');

    // Override setTimeout locally only for fast test polling via interval=0.01? Note: pollGitHubDeviceToken enforces Math.max(5, interval) -> let's test with a mocked setTimeout
    const origSetTimeout = global.setTimeout;
    global.setTimeout = (fn) => origSetTimeout(fn, 1);
    try {
      const res = await service.pollGitHubDeviceToken(device.device_code, 5, 'Ov23liTestClient');
      assert.equal(res.success, true);
      assert.equal(res.gistId, 'gist_existente_1');
      assert.equal(res.username, 'weslley');
      assert.equal(service.cache.get('note_gh_1').content, 'Nota do GitHub');
      assert.equal(service.config.autoGistSync, true);
    } finally {
      global.setTimeout = origSetTimeout;
    }
  });

  it('hasOfficialGitHubOAuth deve retornar true com o Client ID oficial configurado', () => {
    setupChromeMock();
    const service = new WebNotesService();
    assert.equal(service.hasOfficialGitHubOAuth(), true);
  });

  it('deve tratar access_denied no Device Flow e limpar proteção ao chamar disconnectGitHub', async () => {
    setupChromeMock();
    const service = new WebNotesService();
    await service.init();

    global.fetch = async (url) => {
      if (url === 'https://github.com/login/oauth/access_token') {
        return { ok: true, status: 200, json: async () => ({ error: 'access_denied' }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const origSetTimeout = global.setTimeout;
    global.setTimeout = (fn) => origSetTimeout(fn, 1);
    try {
      await assert.rejects(
        () => service.pollGitHubDeviceToken('dev_denied', 5),
        /Autorização negada/
      );
    } finally {
      global.setTimeout = origSetTimeout;
    }

    await service.saveConfig({ gistToken: 'gho_abc', autoGistSync: true, githubUsername: 'weslley' });
    assert.equal(service.getBackupProtectionStatus().isProtected, true);

    await service.disconnectGitHub();
    assert.equal(service.config.gistToken, '');
    assert.equal(service.config.autoGistSync, false);
    assert.equal(service.getBackupProtectionStatus().isProtected, false);
  });

  it('deve restaurar notas e scratchpad do Google Drive em instalação limpa (sem googleDriveFileId)', async () => {
    setupChromeMock({ manifestOAuthClientId: '123456-oficial.apps.googleusercontent.com' });
    chrome.identity.getAuthToken = (_opts, cb) => cb('drive_token_reinstall');

    const service = new WebNotesService();
    await service.init();
    assert.equal(service.cache.size, 0);

    const backupPayload = {
      app: 'MyNoteBlocks',
      notes: [
        { id: 'note_drv_1', type: 'domain', targetKey: 'domain:google.com', content: 'Restaurado do Drive', updatedAt: Date.now() }
      ],
      scratchpad: 'Rascunho restaurado',
      scratchpadUpdatedAt: Date.now()
    };

    global.fetch = async (url, opts = {}) => {
      if (url.includes('/drive/v3/files?') && (!opts.method || opts.method === 'GET')) {
        return { ok: true, status: 200, json: async () => ({ files: [{ id: 'drive_backup_id_99' }] }) };
      }
      if (url.includes('/drive/v3/files/drive_backup_id_99?alt=media')) {
        return { ok: true, status: 200, json: async () => backupPayload };
      }
      if (url.includes('/upload/drive/v3/files/drive_backup_id_99')) {
        return { ok: true, status: 200, json: async () => ({ id: 'drive_backup_id_99' }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const res = await service.syncWithGoogleDrive({ interactive: true });
    assert.equal(res.success, true);
    assert.equal(res.fileId, 'drive_backup_id_99');
    assert.equal(service.cache.get('note_drv_1').content, 'Restaurado do Drive');
    assert.equal(service.getScratchpad(), 'Rascunho restaurado');
  });
});
