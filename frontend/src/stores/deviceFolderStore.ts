import { useState, useEffect, useCallback } from 'react';

export const deviceFolderSupported =
  typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

const DB_NAME = 'vitae-forge';
const STORE_NAME = 'device-folder';
const KEY = 'export-folder';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB unavailable'));
    request.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
}

async function readStoredHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openDatabase();
    try {
      return await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
        const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(KEY);
        request.onsuccess = () => resolve((request.result as FileSystemDirectoryHandle | undefined) ?? null);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

async function writeStoredHandle(handle: FileSystemDirectoryHandle | null): Promise<void> {
  try {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        if (handle) store.put(handle, KEY);
        else store.delete(KEY);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Storage unavailable (private mode): keep the handle in memory for this session.
  }
}

class DeviceFolderStore {
  private handle: FileSystemDirectoryHandle | null = null;
  private permission: PermissionState | null = null;
  private listeners = new Set<() => void>();
  private loadRequest: Promise<void> | null = null;

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach(listener => listener());
  }

  getHandle() {
    return this.handle;
  }

  getPermission() {
    return this.permission;
  }

  load() {
    if (!deviceFolderSupported) return Promise.resolve();
    if (!this.loadRequest) {
      this.loadRequest = this.restore().finally(() => {
        this.loadRequest = null;
      });
    }
    return this.loadRequest;
  }

  private async restore() {
    const stored = await readStoredHandle();
    if (!stored) return;
    this.handle = stored;
    this.permission = await this.query();
    this.notify();
  }

  private async query(): Promise<PermissionState | null> {
    if (!this.handle) return null;
    try {
      return await this.handle.queryPermission({ mode: 'readwrite' });
    } catch {
      return null;
    }
  }

  async pick() {
    if (!deviceFolderSupported) {
      throw new Error('Folder picking is not supported in this browser.');
    }
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    this.handle = handle;
    this.permission = await this.query();
    if (this.permission !== 'granted') {
      try {
        this.permission = await handle.requestPermission({ mode: 'readwrite' });
      } catch {
        // Permission stays 'prompt'; it is requested again on the next save.
      }
    }
    await writeStoredHandle(handle);
    this.notify();
    return handle;
  }

  async clear() {
    this.handle = null;
    this.permission = null;
    await writeStoredHandle(null);
    this.notify();
  }

  private async ensureWriteAccess(): Promise<FileSystemDirectoryHandle> {
    if (!this.handle) {
      throw new Error('Choose a folder on this device first.');
    }
    let permission = await this.query();
    if (permission !== 'granted') {
      permission = await this.handle.requestPermission({ mode: 'readwrite' });
    }
    this.permission = permission;
    this.notify();
    if (permission !== 'granted') {
      throw new Error('Write access to the chosen folder was not granted.');
    }
    return this.handle;
  }

  async writePdf(filename: string, blob: Blob) {
    const handle = await this.ensureWriteAccess();
    const file = await handle.getFileHandle(filename, { create: true });
    const writable = await file.createWritable();
    try {
      await writable.write(blob);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => undefined);
      throw error;
    }
  }
}

export const deviceFolderStore = new DeviceFolderStore();

export function useDeviceFolder() {
  const [handle, setHandle] = useState<FileSystemDirectoryHandle | null>(deviceFolderStore.getHandle());
  const [permission, setPermission] = useState<PermissionState | null>(deviceFolderStore.getPermission());

  useEffect(() => {
    const unsubscribe = deviceFolderStore.subscribe(() => {
      setHandle(deviceFolderStore.getHandle());
      setPermission(deviceFolderStore.getPermission());
    });
    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    void deviceFolderStore.load();
  }, []);

  const pick = useCallback(() => deviceFolderStore.pick(), []);
  const clear = useCallback(() => deviceFolderStore.clear(), []);
  const writePdf = useCallback((filename: string, blob: Blob) => deviceFolderStore.writePdf(filename, blob), []);

  return {
    supported: deviceFolderSupported,
    handle,
    name: handle?.name ?? '',
    permission,
    pick,
    clear,
    writePdf,
  };
}
