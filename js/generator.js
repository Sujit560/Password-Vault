/**
 * Password Generator Module
 * Generates secure random passwords and passphrases using crypto.getRandomValues()
 * No Math.random() - only cryptographically secure random
 */

import { wordlist } from '../data/wordlist.js';

/**
 * Generate cryptographically secure random integer in range [0, max)
 * Avoids modulo bias using rejection sampling
 * @param {number} max - Exclusive upper bound
 * @returns {number} Random integer
 */
function secureRandomInt(max) {
  if (max <= 0) throw new Error('Max must be positive');
  if (max > 0x7FFFFFFF) throw new Error('Max too large');

  const bytesNeeded = Math.ceil(Math.log2(max) / 8);
  const maxValid = Math.floor(0x100 ** bytesNeeded / max) * max;

  const array = new Uint8Array(bytesNeeded);
  let randomValue;

  do {
    crypto.getRandomValues(array);
    randomValue = 0;
    for (let i = 0; i < bytesNeeded; i++) {
      randomValue = (randomValue << 8) + array[i];
    }
  } while (randomValue >= maxValid);

  return randomValue % max;
}

/**
 * Shuffle array using Fisher-Yates with secure random
 * @param {Array} array - Array to shuffle (in place)
 * @returns {Array} Shuffled array
 */
function secureShuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

/**
 * Generate a random password
 * @param {Object} options - Generation options
 * @param {number} options.length - Password length
 * @param {boolean} options.upper - Include uppercase
 * @param {boolean} options.lower - Include lowercase
 * @param {boolean} options.numbers - Include numbers
 * @param {boolean} options.symbols - Include symbols
 * @param {boolean} options.excludeLookalike - Exclude similar looking chars
 * @returns {string} Generated password
 */
export function generatePassword(options) {
  let charset = '';

  // Define character sets
  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const lower = 'abcdefghijklmnopqrstuvwxyz';
  const numbers = '0123456789';
  const symbols = '!@#$%^&*()_+-=[]{}|;:,.<>?';

  // Lookalike characters to optionally exclude
  const lookalikes = new Set(['0', 'O', '1', 'l', 'I', '|']);

  if (options.upper) {
    charset += options.excludeLookalike
      ? upper.split('').filter(c => !lookalikes.has(c)).join('')
      : upper;
  }
  if (options.lower) {
    charset += options.excludeLookalike
      ? lower.split('').filter(c => !lookalikes.has(c)).join('')
      : lower;
  }
  if (options.numbers) {
    charset += options.excludeLookalike
      ? numbers.split('').filter(c => !lookalikes.has(c)).join('')
      : numbers;
  }
  if (options.symbols) {
    charset += symbols; // Symbols don't have lookalikes
  }

  if (charset.length === 0) {
    throw new Error('At least one character type must be selected');
  }

  let password = '';
  for (let i = 0; i < options.length; i++) {
    const idx = secureRandomInt(charset.length);
    password += charset[idx];
  }

  return password;
}

/**
 * Generate a random passphrase
 * @param {Object} options - Generation options
 * @param {number} options.wordCount - Number of words (4-6)
 * @param {string} options.separator - Word separator
 * @param {boolean} options.capitalize - Capitalize first letter of each word
 * @param {boolean} options.addNumber - Add a random number at the end
 * @returns {string} Generated passphrase
 */
export function generatePassphrase(options) {
  if (options.wordCount < 4 || options.wordCount > 6) {
    throw new Error('Word count must be between 4 and 6');
  }

  // Select random words without replacement
  const shuffled = secureShuffle([...wordlist]);
  const selectedWords = shuffled.slice(0, options.wordCount);

  let words = selectedWords.map(word => {
    if (options.capitalize) {
      return word.charAt(0).toUpperCase() + word.slice(1);
    }
    return word;
  });

  let passphrase = words.join(options.separator);

  if (options.addNumber) {
    const num = secureRandomInt(100).toString().padStart(2, '0');
    passphrase += options.separator + num;
  }

  return passphrase;
}

/**
 * Get entropy estimate for password
 * @param {string} password - Password
 * @param {Object} options - Generation options used
 * @returns {number} Entropy in bits
 */
export function estimateEntropy(password, options) {
  let poolSize = 0;

  if (options.upper) poolSize += 26;
  if (options.lower) poolSize += 26;
  if (options.numbers) poolSize += 10;
  if (options.symbols) poolSize += 32; // Approximate

  if (options.excludeLookalike) {
    // Rough adjustment for excluded chars
    poolSize -= 6;
  }

  if (poolSize === 0) return 0;

  return password.length * Math.log2(poolSize);
}

/**
 * Get entropy estimate for passphrase
 * @param {string} passphrase - Passphrase
 * @param {Object} options - Generation options used
 * @returns {number} Entropy in bits
 */
export function estimatePassphraseEntropy(passphrase, options) {
  // Entropy = log2(wordlist_size^word_count)
  const wordCount = options.wordCount;
  const listSize = wordlist.length;
  let entropy = wordCount * Math.log2(listSize);

  // Add entropy for capitalization (1 bit per word)
  if (options.capitalize) {
    entropy += wordCount;
  }

  // Add entropy for number (log2(100) ≈ 6.6 bits)
  if (options.addNumber) {
    entropy += Math.log2(100);
  }

  return entropy;
}