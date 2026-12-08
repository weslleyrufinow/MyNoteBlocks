const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const LocalFolderBackup = require('../local-backup.js');

function createMockDirectoryHandle(name = 'MyNoteBlocks-Backup', initialFiles = {}, initialPermission = 'granted') {
  const files = new Map(Object.entries(initialFiles));
  let permissionState = initialPermission;

  const makeFileHandle = (fileName) => ({
    kind: 'file',
    name: fileName,
    async getFile() {
      if (!files.has(fileName)) {
        const err = new Error('File not found');
        err.name = 'NotFoundError';
        throw err;
      }
      const content = files.get(fileName);
      return {
        async text() {
          return content;
        }
      };
    },
    async createWritable() {
      let buffer = '';
      return {
        async write(data) {
          buffer += String(data);
        },
        async close() {
          files.set(fileName, buffer);
        }
      };
    }
  });

  return {
    kind: 'directory',
    name,
    _files: files,
    _setPermission(state) {
      permissionState = state;
    },
    async queryPermission() {
      return permissionState;
    },
    async requestPermission() {
      permissionState = 'granted';
      return permissionState;
    },
    async getFileHandle(fileName, opts = {}) {
      if (!files.has(fileName)) {
        if (opts.create) {
          files.set(fileName, '');
        } else {
          const err = new Error(`File not found: ${fileName}`);
          err.name = 'NotFoundError';
          throw err;
        }
      }
      return makeFileHandle(fileName);
    },
    async removeEntry(fileName) {
      files.delete(fileName);
    },
    async *values() {
      for (const fileName of files.keys()) {
        yield makeFileHandle(fileName);
      }
    }
  };
}

function setupBrowserMock(dirHandle) {
  const idbStore = new Map();

  global.window = {
    async showDirectoryPicker() {
      return dirHandle;
    }
  };

  global.indexedDB = {
    open() {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      const db = {
        objectStoreNames: { contains: () => true },
        createObjectStore: () => {},
        close: () => {},
        transaction: () => {
          const tx = {
            oncomplete: null,
            onerror: null,
            objectStore: () => ({
              put(val, key) {
                idbStore.set(key, val);
                queueMicrotask(() => tx.oncomplete && tx.oncomplete());
              },
              get(key) {
                const getReq = { result: idbStore.get(key), onsuccess: null, onerror: null };
                queueMicrotask(() => getReq.onsuccess && getReq.onsuccess());
                return getReq;
              },
              delete(key) {
                idbStore.delete(key);
                queueMicrotask(() => tx.oncomplete && tx.oncomplete());
              }
            })
          };
          return tx;
        }
      };
      req.result = db;
      queueMicrotask(() => req.onsuccess && req.onsuccess());
      return req;
    }
  };

  return idbStore;
}

describe('MyNoteBlocks - Backup Automático em Pasta Local', () => {
  let mockDir;

  beforeEach(() => {
    mockDir = createMockDirectoryHandle('Documentos-Backup');
    setupBrowserMock(mockDir);
  });

  it('deve selecionar pasta, gravar mynoteblocks-latest.json e snapshot diário', async () => {
    const picked = await LocalFolderBackup.pickDirectory();
    assert.equal(picked.ok, true);
    assert.equal(picked.name, 'Documentos-Backup');

    const payload = JSON.stringify({ app: 'MyNoteBlocks', notes: [{ id: 'n1', content: 'Teste' }] });
    const res = await LocalFolderBackup.writeBackup(payload);

    assert.equal(res.ok, true);
    assert.equal(res.fileName, 'mynoteblocks-latest.json');
    assert.equal(mockDir._files.get('mynoteblocks-latest.json'), payload);

    const todayName = `mynoteblocks-backup-${new Date().toISOString().slice(0, 10)}.json`;
    assert.equal(mockDir._files.get(todayName), payload);
  });

  it('deve manter retenção máxima de 7 snapshots diários removendo os mais antigos', async () => {
    await LocalFolderBackup.pickDirectory();

    for (let day = 1; day <= 9; day++) {
      const name = `mynoteblocks-backup-2026-01-0${day}.json`;
      mockDir._files.set(name, '{}');
    }

    await LocalFolderBackup.writeBackup('{"notes":[]}', { retentionDays: 7 });

    const remainingSnapshots = Array.from(mockDir._files.keys())
      .filter((k) => k.startsWith('mynoteblocks-backup-'))
      .sort();

    assert.equal(remainingSnapshots.length, 7);
    assert.equal(remainingSnapshots.includes('mynoteblocks-backup-2026-01-01.json'), false);
    assert.equal(remainingSnapshots.includes('mynoteblocks-backup-2026-01-02.json'), false);
    assert.equal(remainingSnapshots.includes('mynoteblocks-backup-2026-01-03.json'), false);
    assert.equal(remainingSnapshots.includes('mynoteblocks-backup-2026-01-04.json'), true);
  });

  it('deve sinalizar needsPermission quando permissão expirar e permitir reautorização em 1 clique', async () => {
    await LocalFolderBackup.pickDirectory();
    mockDir._setPermission('prompt');

    const status = await LocalFolderBackup.getStatus();
    assert.equal(status.configured, true);
    assert.equal(status.permission, 'prompt');

    const silentAttempt = await LocalFolderBackup.writeBackup('{"notes":[]}', { requestPermission: false });
    assert.equal(silentAttempt.ok, false);
    assert.equal(silentAttempt.needsPermission, true);

    const reauthAttempt = await LocalFolderBackup.writeBackup('{"notes":[]}', { requestPermission: true });
    assert.equal(reauthAttempt.ok, true);
  });

  it('deve restaurar do mynoteblocks-latest.json ou do snapshot diário mais recente como fallback', async () => {
    await LocalFolderBackup.pickDirectory();
    mockDir._files.set('mynoteblocks-backup-2026-12-01.json', '{"notes":[{"id":"old"}]}');
    mockDir._files.set('mynoteblocks-backup-2026-12-08.json', '{"notes":[{"id":"newest"}]}');

    const restoredFallback = await LocalFolderBackup.readLatestBackup();
    assert.equal(restoredFallback, '{"notes":[{"id":"newest"}]}');

    mockDir._files.set('mynoteblocks-latest.json', '{"notes":[{"id":"latest"}]}');
    const restoredLatest = await LocalFolderBackup.readLatestBackup();
    assert.equal(restoredLatest, '{"notes":[{"id":"latest"}]}');
  });
});
