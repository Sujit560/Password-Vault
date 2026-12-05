/**
 * Strength Checker Module
 * Uses zxcvbn for password strength scoring
 * Includes common password detection and crack time estimation
 */

import { commonPasswords } from '../data/commonPasswords.js';

// Cache for zxcvbn to avoid reloading
let zxcvbnCache = null;

/**
 * Load zxcvbn from CDN
 * @returns {Promise<Function>} zxcvbn function
 */
async function loadZxcvbn() {
  if (zxcvbnCache) return zxcvbnCache;

  // zxcvbn is loaded via script tag in HTML, but we verify it's available
  if (typeof window.zxcvbn === 'function') {
    zxcvbnCache = window.zxcvbn;
    return zxcvbnCache;
  }

  // Fallback: load dynamically if not present
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/zxcvbn@4.4.2/dist/zxcvbn.min.js';
    script.integrity = 'sha384-...'; // Would add actual integrity hash
    script.crossOrigin = 'anonymous';
    script.onload = () => {
      zxcvbnCache = window.zxcvbn;
      resolve(zxcvbnCache);
    };
    script.onerror = () => reject(new Error('Failed to load zxcvbn'));
    document.head.appendChild(script);
  });
}

/**
 * Check if password is in common passwords list
 * @param {string} password - Password to check
 * @returns {boolean} True if common password
 */
export function isCommonPassword(password) {
  return commonPasswords.has(password.toLowerCase());
}

/**
 * Get strength score and details using zxcvbn
 * @param {string} password - Password to analyze
 * @returns {Promise<Object>} Strength analysis results
 */
export async function getStrength(password) {
  const zxcvbn = await loadZxcvbn();
  const result = zxcvbn(password);

  // Common password override - if it's a common password, force score to 0
  const common = isCommonPassword(password);
  const score = common ? 0 : result.score; // 0-4 scale

  // Calculate crack times for two scenarios
  const crackTimes = calculateCrackTimes(result.crack_times_display);

  return {
    score,
    label: getScoreLabel(score),
    common,
    crackTimes,
    feedback: result.feedback,
    // Checklist items
    checklist: {
      length: password.length >= 12,
      notCommon: !common,
      noRepeats: !hasRepeatedPatterns(password),
      noKeyboardPatterns: !hasKeyboardPatterns(password),
      notBreached: null // Will be filled by breach check
    }
  };
}

/**
 * Convert zxcvbn score to label
 * @param {number} score - 0-4 score
 * @returns {string} Label
 */
function getScoreLabel(score) {
  const labels = ['Weak', 'Fair', 'Good', 'Strong', 'Very Strong'];
  return labels[score] || 'Weak';
}

/**
 * Calculate human-readable crack times for two scenarios
 * @param {Object} crackTimes - zxcvbn crack_times_display object
 * @returns {Object} Formatted crack times
 */
function calculateCrackTimes(crackTimes) {
  // Online attack with rate limiting: ~100 guesses/second
  // Offline attack with fast GPU: ~10^10 guesses/second (10 billion)

  const onlineGuessesPerSec = 100;
  const offlineGuessesPerSec = 1e10;

  // zxcvbn provides seconds for different scenarios
  // We'll use its offline_fast_hashing_1e10_per_second as base
  const offlineSeconds = crackTimes.offline_fast_hashing_1e10_per_second || 0;
  const onlineSeconds = offlineSeconds * (offlineGuessesPerSec / onlineGuessesPerSec);

  return {
    online: formatTime(onlineSeconds),
    offline: formatTime(offlineSeconds)
  };
}

/**
 * Format seconds into human-readable time
 * @param {number} seconds - Time in seconds
 * @returns {string} Human readable time
 */
function formatTime(seconds) {
  if (seconds < 1) return 'instant';
  if (seconds < 60) return `${Math.round(seconds)} seconds`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} hours`;
  if (seconds < 31536000) return `${Math.round(seconds / 86400)} days`;
  if (seconds < 3153600000) return `${Math.round(seconds / 31536000)} years`;
  return 'centuries';
}

/**
 * Check for repeated patterns (aaa, 111, abcabc)
 * @param {string} password - Password to check
 * @returns {boolean} True if has repeated patterns
 */
function hasRepeatedPatterns(password) {
  // Check for 3+ repeated characters
  if (/(.)\1{2,}/.test(password)) return true;

  // Check for repeated substrings (length 2-4)
  for (let len = 2; len <= 4; len++) {
    for (let i = 0; i <= password.length - len * 2; i++) {
      const sub = password.substr(i, len);
      if (password.indexOf(sub, i + len) !== -1) return true;
    }
  }

  return false;
}

/**
 * Check for keyboard patterns (qwerty, asdf, 1234)
 * @param {string} password - Password to check
 * @returns {boolean} True if has keyboard patterns
 */
function hasKeyboardPatterns(password) {
  const lower = password.toLowerCase();

  // Common keyboard patterns
  const patterns = [
    'qwertyuiop', 'asdfghjkl', 'zxcvbnm',
    '1234567890', '0987654321',
    'qwerty', 'asdfgh', 'zxcvbn',
    '123456', '654321',
    'abcdefghijklmnopqrstuvwxyz',
    'zyxwvutsrqponmlkjihgfedcba'
  ];

  // Check forward and reverse patterns of length 3+
  for (const pattern of patterns) {
    for (let i = 0; i <= pattern.length - 3; i++) {
      for (let len = 3; len <= pattern.length - i; len++) {
        const sub = pattern.substr(i, len);
        if (lower.includes(sub)) return true;
        // Check reverse
        const rev = sub.split('').reverse().join('');
        if (lower.includes(rev)) return true;
      }
    }
  }

  return false;
}

/**
 * Get plain language tips from zxcvbn feedback
 * @param {Object} feedback - zxcvbn feedback object
 * @returns {Array<string>} Array of tip strings
 */
export function getTips(feedback) {
  const tips = [];

  if (feedback.warning) {
    tips.push(feedback.warning);
  }

  feedback.suggestions.forEach(suggestion => {
    tips.push(suggestion);
  });

  return tips;
}