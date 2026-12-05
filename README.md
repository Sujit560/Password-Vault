# Password Toolkit

A privacy-first, zero-knowledge password toolkit built for learning cybersecurity concepts. Features real-time strength checking with zxcvbn, breach detection via Have I Been Pwned k-anonymity API, and a secure password/passphrase generator using the Web Crypto API.

## Features

### 🔍 Strength Checker
- Real-time password scoring using **zxcvbn** (Dropbox's algorithm)
- Common password detection (200+ bundled passwords) - instantly flags `password123`, `iloveyou`, etc.
- Crack time estimates for two scenarios:
  - **Online attack** (rate-limited, ~100 guesses/sec)
  - **Offline attack** (fast GPU rig, ~10 billion guesses/sec)
- Live checklist: length, common password, repeated patterns, keyboard patterns, breach status
- Plain-language improvement tips from zxcvbn feedback

### 🛡️ Breach Check
- Uses **Have I Been Pwned** k-anonymity API
- Only first 5 characters of SHA-1 hash sent to server
- Full hash comparison happens locally in your browser
- 600ms debounce, graceful network error handling
- "How does this work?" popup explaining k-anonymity

### 🎲 Generator
- **Password mode**: Length slider (8-64), toggles for uppercase, lowercase, numbers, symbols, exclude look-alikes (0/O, 1/l/I/|)
- **Passphrase mode**: 4-6 random words from 1,200+ word EFF-style list, configurable separator, optional capitalization and trailing number
- Cryptographically secure random using `crypto.getRandomValues()` (no `Math.random()`)
- Copy button with "Copied!" toast, clipboard auto-clears after 30 seconds
- Shows strength meter and crack times for every generated result

### ✨ Polish
- Dark/light theme toggle (saved to localStorage, never stores passwords)
- Smooth strength bar animation
- Confetti celebration on Strong result
- ARIA live regions for screen readers
- Full keyboard accessibility (arrow keys for tabs, Escape for modal, Ctrl+Enter to generate)
- Responsive design works on mobile

## Privacy

**Typed passwords are never sent to a server, logged, or stored in plaintext.**
- Strength checking runs entirely in your browser (zxcvbn loaded via CDN)
- Breach check uses k-anonymity: only 5-char hash prefix leaves your browser
- No analytics, no tracking, no cookies
- Theme preference is the only thing saved to localStorage

## Disclaimer

⚠️ **This is an unaudited learning project built for a university cybersecurity club interview.** It has not been professionally security audited. Do not use this tool for your real passwords or sensitive credentials. Use a reputable, audited password manager instead.

## Tech Stack

- Plain HTML, CSS, vanilla JavaScript (ES modules)
- No build step, no frameworks, no bundlers
- Libraries via CDN (zxcvbn@4.4.2 pinned)
- Web Crypto API for all cryptographic operations
- Runs entirely in the browser

## Run Locally

Because ES modules don't work when opening `index.html` directly via `file://` protocol (CORS restrictions), you **must** serve the files over HTTP:

### Option 1: VS Code Live Server (Recommended)
1. Open this folder in VS Code
2. Install the "Live Server" extension
3. Right-click `index.html` → "Open with Live Server"

### Option 2: Python
```bash
python -m http.server 8000
# Then open http://localhost:8000
```

### Option 3: Node.js
```bash
npx serve .
# Or: npx http-server .
```

### Option 4: PHP
```bash
php -S localhost:8000
```

## Testing Checklist

| Test | Expected Result |
|------|-----------------|
| Type `password123` | Strength bar **red**, label "Common password - easily hacked!", checklist "Not a common password" fails |
| Type `iloveyou` | Same as above - red bar, common password warning |
| Type `Tr0ub4dor&3` | Fair/Good (zxcvbn recognizes common pattern) |
| Type `correct horse battery staple` | **Green** bar, "Strong" or "Very Strong" label |
| Generate 6-word passphrase with caps + number | **Green** bar, high entropy (~80+ bits) |
| Click "How does this work?" | Modal opens with k-anonymity explanation |
| Toggle theme | Dark ↔ Light, persists after reload |
| Press Ctrl+Enter in Generator | Generates password |
| Press Escape in modal | Closes modal |
| Arrow keys in tabs | Switches tabs |

## Project Structure

```
├── index.html          # Main HTML
├── css/
│   └── style.css       # All styles (dark/light, responsive, animations)
├── js/
│   ├── main.js         # Entry point
│   ├── ui.js           # All DOM interactions, tabs, theme, accessibility
│   ├── strength.js     # zxcvbn integration, common passwords, crack times, checklist
│   ├── breach.js       # HIBP k-anonymity breach check
│   └── generator.js    # Secure password/passphrase generation
├── data/
│   ├── commonPasswords.js  # 200+ common passwords
│   └── wordlist.js         # 1,200+ words for passphrases
└── CLAUDE.md           # Project rules for AI assistant
```

## Cryptography & Randomness Audit

| Location | Operation | Why Safe |
|----------|-----------|----------|
| `js/breach.js:sha1()` | `crypto.subtle.digest('SHA-1', ...)` | Web Crypto API, standard hash |
| `js/generator.js:secureRandomInt()` | `crypto.getRandomValues()` + rejection sampling | No modulo bias, cryptographically secure |
| `js/generator.js:secureShuffle()` | Fisher-Yates with `secureRandomInt()` | Unbiased shuffle |
| `js/generator.js:generatePassword()` | Uses `secureRandomInt()` for charset selection | Uniform distribution |
| `js/generator.js:generatePassphrase()` | Uses `secureShuffle()` for word selection | No duplicate words, uniform |

**No `Math.random()` anywhere. No custom crypto. No hardcoded keys.**

## Known Limitations

1. **Wordlist size**: Uses ~1,200 words instead of full 7,776 EFF list (passphrase entropy ~11 bits/word vs 12.9). Still strong for 4-6 words (~44-66 bits).
2. **No vault yet**: Encrypted vault tab planned for future session.
3. **zxcvbn CDN**: Loads from jsdelivr; offline use requires local copy.
4. **SHA-1 for HIBP**: Required by HIBP API (not a security risk here - it's just a lookup index).
5. **No password history**: Each check/generation is independent.
6. **Browser support**: Requires modern browser with Web Crypto API and ES modules.

## Suggested Commit Message

```
feat: initial password toolkit with checker, breach check, generator

- Strength checker with zxcvbn, 200+ common passwords, crack times
- HIBP k-anonymity breach check (SHA-1 prefix only)
- Secure generator: passwords + passphrases via crypto.getRandomValues()
- Dark/light theme, confetti, ARIA live, keyboard accessible
- Privacy-first: no server calls with secrets, no logging
- Runs 100% in browser, no build step

Co-Authored-By: Claude Code <noreply@anthropic.com>
```