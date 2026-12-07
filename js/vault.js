/**
 * Vault Crypto Module - Zero-knowledge encryption using Web Crypto API
 * - PBKDF2-SHA-256, 600,000 iterations, 16-byte salt
 * - AES-256-GCM with a fresh random 12-byte IV on every save
 * - Non-extractable CryptoKey
 * - Master password, key, and plaintext never touch storage
 *
 * FIX NOTES:
 * - saveVault() used to store a different IV than the one used to encrypt,
 *   so the saved vault could never be decrypted again. It now stores the IV
 *   returned by encryptVault().
 * - The salt is now kept in memory after unlock (currentSalt) instead of being
 *   re-read from IndexedDB on every save.
 */

const KDF_ITERATIONS = 600000;
const KDF_ALGORITHM = 'PBKDF2';
const HASH_ALGORITHM = 'SHA-256';
const KEY_LENGTH = 256; // bits
const ENCRYPT_ALGORITHM = 'AES-GCM';
const IV_LENGTH = 12; // bytes
const SALT_LENGTH = 16; // bytes
const VAULT_VERSION = 1;

let cryptoKey = null;
let decryptedVault = null;
let currentSalt = null; // salt of the currently unlocked vault (needed by saveVault)
let failedAttempts = 0;
let lastFailedAttempt = 0;

/**
 * Generate cryptographically secure random bytes
 * @param {number} length - Number of bytes
 * @returns {Uint8Array}
 */
function getRandomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

/**
 * Derive encryption key from master password using PBKDF2
 * @param {string} masterPassword - User's master password
 * @param {Uint8Array} salt - 16-byte salt
 * @returns {Promise<CryptoKey>} Non-extractable AES-GCM key
 */
export async function deriveKey(masterPassword, salt) {
  const encoder = new TextEncoder();
  const passwordBuffer = encoder.encode(masterPassword);

  // Import password as key material
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    passwordBuffer,
    { name: KDF_ALGORITHM },
    false,
    ['deriveKey']
  );

  // Derive AES-GCM key
  const derivedKey = await crypto.subtle.deriveKey(
    {
      name: KDF_ALGORITHM,
      salt,
      iterations: KDF_ITERATIONS,
      hash: HASH_ALGORITHM
    },
    keyMaterial,
    { name: ENCRYPT_ALGORITHM, length: KEY_LENGTH },
    false, // non-extractable
    ['encrypt', 'decrypt']
  );

  return derivedKey;
}

/**
 * Encrypt vault data as a JSON blob.
 * Generates a fresh random IV and RETURNS it. Callers must store this IV.
 * @param {Object} vault - Plain vault object { entries: [...] }
 * @param {CryptoKey} key - Derived encryption key
 * @returns {Promise<{iv: Uint8Array, ciphertext: Uint8Array}>}
 */
export async function encryptVault(vault, key) {
  const encoder = new TextEncoder();
  const plaintext = encoder.encode(JSON.stringify(vault));
  const iv = getRandomBytes(IV_LENGTH);

  const ciphertext = await crypto.subtle.encrypt(
    { name: ENCRYPT_ALGORITHM, iv },
    key,
    plaintext
  );

  return {
    iv,
    ciphertext: new Uint8Array(ciphertext)
  };
}

/**
 * Decrypt vault data
 * @param {Uint8Array} ciphertext - Encrypted data
 * @param {Uint8Array} iv - Initialization vector
 * @param {CryptoKey} key - Derived encryption key
 * @returns {Promise<Object>} Decrypted vault object
 * @throws {Error} If decryption fails (wrong password or corrupted data)
 */
export async function decryptVault(ciphertext, iv, key) {
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: ENCRYPT_ALGORITHM, iv },
      key,
      ciphertext
    );

    const decoder = new TextDecoder();
    const json = decoder.decode(plaintext);
    return JSON.parse(json);
  } catch (error) {
    // AES-GCM decryption fails with a wrong key or tampered/corrupted data
    throw new Error('Decryption failed');
  }
}

/**
 * Create a new vault (first run)
 * @param {string} masterPassword - Master password
 * @returns {Promise<Object>} Vault package for storage
 *
 * NOTE: this only builds the package. After saving it to IndexedDB, the UI
 * should call unlockVault() with the same password so the key and salt are
 * available in memory for later saves.
 */
export async function createVault(masterPassword) {
  const salt = getRandomBytes(SALT_LENGTH);
  const key = await deriveKey(masterPassword, salt);

  const initialVault = { entries: [] };
  const { iv, ciphertext } = await encryptVault(initialVault, key);

  return {
    version: VAULT_VERSION,
    kdfParams: {
      algorithm: KDF_ALGORITHM,
      iterations: KDF_ITERATIONS,
      hash: HASH_ALGORITHM,
      keyLength: KEY_LENGTH
    },
    salt: Array.from(salt),
    iv: Array.from(iv),
    ciphertext: Array.from(ciphertext)
  };
}

/**
 * Unlock existing vault
 * @param {string} masterPassword - Master password
 * @param {Object} storedVault - Stored vault data from IndexedDB
 * @returns {Promise<Object>} Decrypted vault
 * @throws {Error} If password is wrong or stored data is damaged
 */
export async function unlockVault(masterPassword, storedVault) {
  // Brute-force friction (in-memory only; real protection is the slow PBKDF2)
  const now = Date.now();
  if (failedAttempts >= 5) {
    const delay = Math.min(1000 * Math.pow(2, failedAttempts - 5), 60000); // max 60s
    if (now - lastFailedAttempt < delay) {
      const remaining = Math.ceil((delay - (now - lastFailedAttempt)) / 1000);
      throw new Error(`Too many failed attempts. Try again in ${remaining} seconds.`);
    }
  }

  // Validate the stored record so damaged data is not reported as a wrong password
  if (
    !storedVault ||
    !Array.isArray(storedVault.salt) || storedVault.salt.length !== SALT_LENGTH ||
    !Array.isArray(storedVault.iv) || storedVault.iv.length !== IV_LENGTH ||
    !Array.isArray(storedVault.ciphertext) || storedVault.ciphertext.length < 16
  ) {
    throw new Error('Stored vault data is damaged');
  }

  const salt = new Uint8Array(storedVault.salt);
  const iv = new Uint8Array(storedVault.iv);
  const ciphertext = new Uint8Array(storedVault.ciphertext);
  const key = await deriveKey(masterPassword, salt);

  try {
    const vault = await decryptVault(ciphertext, iv, key);

    // Success - reset failed attempts and keep what saveVault() needs in memory
    failedAttempts = 0;
    lastFailedAttempt = 0;
    cryptoKey = key;
    decryptedVault = vault;
    currentSalt = salt;

    return vault;
  } catch (error) {
    failedAttempts++;
    lastFailedAttempt = Date.now();
    throw new Error('Incorrect master password');
  }
}

/**
 * Save vault: re-encrypt with a fresh IV and return the package to store.
 * @param {Object} vault - Current vault object
 * @returns {Promise<Object>} Vault package for storage
 */
export async function saveVault(vault) {
  if (!cryptoKey || !currentSalt) throw new Error('Vault not unlocked');

  // encryptVault creates a fresh random IV and returns it. Store THAT IV.
  const { iv, ciphertext } = await encryptVault(vault, cryptoKey);

  return {
    version: VAULT_VERSION,
    kdfParams: {
      algorithm: KDF_ALGORITHM,
      iterations: KDF_ITERATIONS,
      hash: HASH_ALGORITHM,
      keyLength: KEY_LENGTH
    },
    salt: Array.from(currentSalt),
    iv: Array.from(iv),
    ciphertext: Array.from(ciphertext)
  };
}

/**
 * Get current decrypted vault (read-only)
 * @returns {Object|null}
 */
export function getDecryptedVault() {
  return decryptedVault;
}

/**
 * Set decrypted vault (after unlock)
 * @param {Object} vault
 */
export function setDecryptedVault(vault) {
  decryptedVault = vault;
}

/**
 * Get crypto key (for re-encryption)
 * @returns {CryptoKey|null}
 */
export function getCryptoKey() {
  return cryptoKey;
}

/**
 * Lock vault - clear key, salt and data from memory
 */
export function lockVault() {
  cryptoKey = null;
  decryptedVault = null;
  currentSalt = null;
}

/**
 * Check if vault is currently unlocked
 * @returns {boolean}
 */
export function isUnlocked() {
  return cryptoKey !== null && decryptedVault !== null;
}

/**
 * Get failed attempts info for UI
 * @returns {Object}
 */
export function getFailedAttemptsInfo() {
  return {
    count: failedAttempts,
    lastAttempt: lastFailedAttempt
  };
}

/**
 * Reset failed attempts (after successful unlock)
 */
export function resetFailedAttempts() {
  failedAttempts = 0;
  lastFailedAttempt = 0;
}

/**
 * Validate master password strength using zxcvbn
 * @param {string} password - Password to check
 * @returns {Promise<{valid: boolean, message: string}>}
 */
export async function validateMasterPassword(password) {
  // Import strength module dynamically
  const { getStrength } = await import('./strength.js');
  const strength = await getStrength(password);

  if (password.length < 12) {
    return { valid: false, message: 'Master password must be at least 12 characters' };
  }
  if (strength.common) {
    return { valid: false, message: 'Master password is too common - choose something unique' };
  }
  if (strength.score < 2) {
    return { valid: false, message: 'Master password is too weak - use a longer, more complex password' };
  }
  return { valid: true, message: '' };
}

/**
 * Generate a unique ID for vault entries
 * @returns {string}
 */
export function generateEntryId() {
  const bytes = getRandomBytes(8);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Create a new vault entry object
 * @param {Object} data - Entry data
 * @returns {Object} Complete entry
 */
export function createEntry(data) {
  const now = Date.now();
  return {
    id: generateEntryId(),
    title: data.title,
    url: data.url || '',
    username: data.username || '',
    password: data.password || '',
    notes: data.notes || '',
    favorite: data.favorite || false,
    category: data.category || 'other',
    createdAt: now,
    updatedAt: now
  };
}