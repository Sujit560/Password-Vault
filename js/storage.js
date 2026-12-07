/**
 * Storage Module - IndexedDB wrapper for encrypted vault
 * Stores only: { version, kdfParams, salt, iv, ciphertext }
 * Never stores master password, key, or plaintext
 */

const DB_NAME = 'PasswordManagerVault';
const DB_VERSION = 1;
const STORE_NAME = 'vault';

let db = null;

/**
 * Initialize IndexedDB
 * @returns {Promise<IDBDatabase>}
 */
export async function initDB() {
  if (db) return db;

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(new Error('Failed to open IndexedDB'));

    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };

    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
  });
}

/**
 * Save encrypted vault blob
 * @param {Object} vaultData - { version, kdfParams, salt, iv, ciphertext }
 * @returns {Promise<void>}
 */
export async function saveVault(vaultData) {
  await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.put({ id: 'main', ...vaultData, updatedAt: Date.now() });

    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error('Failed to save vault'));
  });
}

/**
 * Load encrypted vault blob
 * @returns {Promise<Object|null>} Vault data or null if not exists
 */
export async function loadVault() {
  await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get('main');

    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(new Error('Failed to load vault'));
  });
}

/**
 * Check if vault exists
 * @returns {Promise<boolean>}
 */
export async function vaultExists() {
  const vault = await loadVault();
  return vault !== null;
}

/**
 * Delete vault (for reset/clear data)
 * @returns {Promise<void>}
 */
export async function deleteVault() {
  await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete('main');

    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error('Failed to delete vault'));
  });
}

/**
 * Get vault metadata (version, updatedAt) without decrypting
 * @returns {Promise<Object|null>}
 */
export async function getVaultMeta() {
  await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get('main');

    request.onsuccess = () => {
      const result = request.result;
      if (result) {
        resolve({
          version: result.version,
          updatedAt: result.updatedAt
        });
      } else {
        resolve(null);
      }
    };
    request.onerror = () => reject(new Error('Failed to get vault meta'));
  });
}