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
