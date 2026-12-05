/**
 * Breach Check Module
 * Uses Have I Been Pwned API with k-anonymity
 * Only first 5 chars of SHA-1 hash are sent
 */

const HIBP_API_URL = 'https://api.pwnedpasswords.com/range/';
const DEBOUNCE_MS = 600;

/**
 * Debounce function
 * @param {Function} fn - Function to debounce
 * @param {number} ms - Milliseconds to wait
 * @returns {Function} Debounced function
 */
function debounce(fn, ms) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/**
 * Compute SHA-1 hash of password
 * @param {string} password - Password to hash
 * @returns {Promise<string>} Uppercase hex SHA-1 hash
 */
async function sha1(password) {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-1', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * Check if password has been breached using HIBP k-anonymity
 * @param {string} password - Password to check
 * @returns {Promise<Object>} Breach result { breached: boolean, count: number, error: string|null }
 */
export async function checkBreach(password) {
  if (!password || password.length === 0) {
    return { breached: false, count: 0, error: null };
  }

  try {
    const hash = await sha1(password);
    const prefix = hash.substring(0, 5);
    const suffix = hash.substring(5);

    const response = await fetch(`${HIBP_API_URL}${prefix}`, {
      headers: {
        'Add-Padding': 'true', // Add padding to hide exact prefix length
        'User-Agent': 'PasswordToolkit/1.0 (educational project)'
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const text = await response.text();
    const lines = text.trim().split('\n');

    for (const line of lines) {
      const [hashSuffix, count] = line.split(':');
      if (hashSuffix === suffix) {
        return {
          breached: true,
          count: parseInt(count, 10),
          error: null
        };
      }
    }

    return { breached: false, count: 0, error: null };
  } catch (error) {
    // Network errors are handled gracefully - don't expose details
    console.warn('Breach check failed:', error.message);
    return { breached: false, count: 0, error: 'Network error - check skipped' };
  }
}

/**
 * Create a debounced version of checkBreach
 * @returns {Function} Debounced breach check function
 */
export function createDebouncedBreachCheck() {
  return debounce(async (password, callback) => {
    const result = await checkBreach(password);
    callback(result);
  }, DEBOUNCE_MS);
}

/**
 * Explain k-anonymity in simple terms
 * @returns {string} Explanation HTML
 */
export function getKAnonymityExplanation() {
  return `
    <h3>How does this work?</h3>
    <p><strong>k-anonymity</strong> means your password is never sent to the server.</p>
    <ol>
      <li>Your browser creates a SHA-1 hash of your password (a unique fingerprint)</li>
      <li>Only the <strong>first 5 characters</strong> of that hash are sent to Have I Been Pwned</li>
      <li>The server returns <strong>all hashes</strong> that start with those 5 characters (usually 400-600)</li>
      <li>Your browser checks locally if your full hash is in that list</li>
    </ol>
    <p>This way, the server never knows your password or even your full hash - just that it's one of hundreds.</p>
    <p><em>Source: <a href="https://www.troyhunt.com/ive-just-launched-pwned-passwords-version-2/" target="_blank">Troy Hunt's Pwned Passwords</a></em></p>
  `;
}