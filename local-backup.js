/**
 * MyNoteBlocks - Backup Local Automático (File System Access API + IndexedDB)
 * Permite salvar cópias automáticas em uma pasta escolhida pelo usuário
 * sem abrir janela "Salvar como" e sem poluir a pasta Downloads.
 */

const LOCAL_BACKUP_DB = 'mynoteblocks_local_backup';
const LOCAL_BACKUP_STORE = 'handles';
const LOCAL_BACKUP_KEY = 'backupDir';
const LATEST_BACKUP_FILENAME = 'mynoteblocks-latest.json';
const DAILY_BACKUP_PREFIX = 'mynoteblocks-backup-';

class LocalFolderBackup {
  static isSupported() {
    return (
      typeof window !== 'undefined' &&
      typeof window.showDirectoryPicker === 'function' &&
      typeof indexedDB !== 'undefined'
    );
  }

  static _openDB() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB indisponível.'));
        return;
      }
      const req = indexedDB.open(LOCAL_BACKUP_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(LOCAL_BACKUP_STORE)) {
          db.createObjectStore(LOCAL_BACKUP_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Erro ao abrir IndexedDB.'));
    });
  }

  static async saveDirectoryHandle(dirHandle) {
    const db = await this._openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LOCAL_BACKUP_STORE, 'readwrite');
      tx.objectStore(LOCAL_BACKUP_STORE).put(dirHandle, LOCAL_BACKUP_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Erro ao salvar pasta de backup.'));
      };
    });
  }

  static async getDirectoryHandle() {
    if (typeof indexedDB === 'undefined') return null;
    const db = await this._openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LOCAL_BACKUP_STORE, 'readonly');
      const req = tx.objectStore(LOCAL_BACKUP_STORE).get(LOCAL_BACKUP_KEY);
      req.onsuccess = () => {
        db.close();
        resolve(req.result || null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error || new Error('Erro ao ler pasta de backup.'));
      };
    });
  }

  static async clearDirectoryHandle() {
    if (typeof indexedDB === 'undefined') return;
    const db = await this._openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LOCAL_BACKUP_STORE, 'readwrite');
      tx.objectStore(LOCAL_BACKUP_STORE).delete(LOCAL_BACKUP_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  }

  static async verifyPermission(dirHandle, { request = false } = {}) {
    if (!dirHandle) return 'denied';
    const opts = { mode: 'readwrite' };
    try {
      let state = await dirHandle.queryPermission(opts);
      if (state !== 'granted' && request) {
        state = await dirHandle.requestPermission(opts);
      }
      return state;
    } catch (err) {
      return 'denied';
    }
  }

  static async pickDirectory() {
    if (!this.isSupported()) {
      throw new Error('Seu navegador não suporta seleção persistente de pasta local.');
    }
    const dirHandle = await window.showDirectoryPicker({
      id: 'mynoteblocks_backup',
      mode: 'readwrite'
    });
    const permission = await this.verifyPermission(dirHandle, { request: true });
    if (permission !== 'granted') {
      throw new Error('Permissão de gravação na pasta não concedida.');
    }
    await this.saveDirectoryHandle(dirHandle);
    return { ok: true, name: dirHandle.name, permission };
  }

  static async getStatus() {
    if (!this.isSupported()) {
      return { supported: false, configured: false, permission: 'denied', folderName: '' };
    }
    try {
      const handle = await this.getDirectoryHandle();
      if (!handle) {
        return { supported: true, configured: false, permission: 'prompt', folderName: '' };
      }
      const permission = await this.verifyPermission(handle, { request: false });
      return {
        supported: true,
        configured: true,
        permission,
        folderName: handle.name || ''
      };
    } catch (e) {
      return { supported: true, configured: false, permission: 'denied', folderName: '' };
    }
  }

  static async writeBackup(jsonString, { requestPermission = false, retentionDays = 7 } = {}) {
    if (!this.isSupported()) {
      return { ok: false, unsupported: true };
    }
    const dirHandle = await this.getDirectoryHandle();
    if (!dirHandle) {
      return { ok: false, notConfigured: true };
    }

    const permission = await this.verifyPermission(dirHandle, { request: requestPermission });
    if (permission !== 'granted') {
      return { ok: false, needsPermission: true, folderName: dirHandle.name || '' };
    }

    // 1. Grava arquivo principal sempre atualizado
    await this._writeFile(dirHandle, LATEST_BACKUP_FILENAME, jsonString);

    // 2. Grava snapshot diário (1 por dia) e aplica retenção
    const todayName = `${DAILY_BACKUP_PREFIX}${new Date().toISOString().slice(0, 10)}.json`;
    await this._writeFile(dirHandle, todayName, jsonString);
    await this._pruneOldSnapshots(dirHandle, retentionDays);

    return {
      ok: true,
      fileName: LATEST_BACKUP_FILENAME,
      folderName: dirHandle.name || '',
      timestamp: Date.now()
    };
  }

  static async readLatestBackup({ requestPermission = true } = {}) {
    const dirHandle = await this.getDirectoryHandle();
    if (!dirHandle) {
      throw new Error('Nenhuma pasta de backup configurada.');
    }
    const permission = await this.verifyPermission(dirHandle, { request: requestPermission });
    if (permission !== 'granted') {
      throw new Error('Permissão para ler a pasta de backup não concedida.');
    }

    try {
      const latestHandle = await dirHandle.getFileHandle(LATEST_BACKUP_FILENAME);
      const file = await latestHandle.getFile();
      return await file.text();
    } catch (e) {
      // Fallback: procura o snapshot diário mais recente
      const snapshots = await this._listDailySnapshots(dirHandle);
      if (snapshots.length === 0) {
        throw new Error('Nenhum arquivo de backup do MyNoteBlocks encontrado nesta pasta.');
      }
      const newestName = snapshots[snapshots.length - 1];
      const fileHandle = await dirHandle.getFileHandle(newestName);
      const file = await fileHandle.getFile();
      return await file.text();
    }
  }

  static async _writeFile(dirHandle, fileName, content) {
    const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
  }

  static async _listDailySnapshots(dirHandle) {
    const names = [];
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file' && entry.name.startsWith(DAILY_BACKUP_PREFIX) && entry.name.endsWith('.json')) {
        names.push(entry.name);
      }
    }
    names.sort();
    return names;
  }

  static async _pruneOldSnapshots(dirHandle, retentionDays) {
    if (!retentionDays || retentionDays < 1) return;
    const names = await this._listDailySnapshots(dirHandle);
    if (names.length <= retentionDays) return;
    const toRemove = names.slice(0, names.length - retentionDays);
    for (const oldName of toRemove) {
      try {
        await dirHandle.removeEntry(oldName);
      } catch (e) {}
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = LocalFolderBackup;
}
