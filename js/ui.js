/**
 * UI Module - Password Manager App Shell
 * Handles sidebar navigation, page switching, theme,
 * toast notifications, modals, and embeddable Generator/Checker components
 * Vault functionality moved to vaultUI.js
 */

import { checkBreach, createDebouncedBreachCheck, getKAnonymityExplanation } from './breach.js';
import { getStrength, getTips } from './strength.js';
import { generatePassword, generatePassphrase, estimateEntropy, estimatePassphraseEntropy } from './generator.js';

// ========================================
// State
// ========================================
let currentPage = 'vault';
let theme = localStorage.getItem('theme') || 'dark';
let debouncedBreachCheck = null;
let breachCheckPending = false;
let confettiInterval = null;

// Generator component state
let generatorState = {
  mode: 'password',
  passwordOptions: {
    length: 16,
    upper: true,
    lower: true,
    numbers: true,
    symbols: true,
    excludeLookalike: false,
  },
  passphraseOptions: {
    wordCount: 4,
    separator: '-',
    capitalize: false,
    addNumber: false,
  },
  generatedResult: '',
  generatedStrength: null,
};

// Checker component state
let checkerState = {
  password: '',
  strength: null,
  breachResult: null,
};

// DOM Elements cache
let elements = {};

// ========================================
// Initialization
// ========================================
export async function initUI() {
  cacheElements();
  applyTheme(theme);
  setupEventListeners();
  setupAccessibility();
  initLucideIcons();
  // Lock screen is now handled by vaultUI.js
}

function cacheElements() {
  elements = {
    // App shell
    appShell: document.getElementById('app-shell'),
    sidebar: document.getElementById('sidebar'),
    sidebarToggle: document.getElementById('sidebar-toggle'),
    mobileMenuOverlay: document.getElementById('mobile-menu-overlay'),
    sidebarItems: document.querySelectorAll('.sidebar__item'),
    lockBtn: document.getElementById('lock-btn'),
    pageTitle: document.getElementById('page-title'),
    themeToggle: document.getElementById('theme-toggle'),
    themeIconLight: document.querySelector('.theme-icon-light'),
    themeIconDark: document.querySelector('.theme-icon-dark'),

    // Pages
    pages: document.querySelectorAll('.page'),

    // Modals
    breachModal: document.getElementById('breach-modal'),
    breachModalClose: document.getElementById('breach-modal-close'),
    breachModalBody: document.getElementById('breach-modal-body'),

    // Toast container
    toastContainer: document.getElementById('toast-container'),

    // Settings theme tabs
    settingsThemeTabs: document.querySelectorAll('[data-theme]'),
  };

  // Generator elements (will be populated when generator is rendered)
  elements.generator = {};

  // Checker elements (will be populated when checker is rendered)
  elements.checker = {};
}

function setupEventListeners() {
  // Sidebar navigation
  elements.sidebarItems.forEach(item => {
    item.addEventListener('click', () => showPage(item.dataset.page));
  });

  // Listen for navigation events from other pages (e.g., Health page)
  window.addEventListener('navigate-page', (e) => {
    const pageName = e.detail?.pageName;
    if (pageName) {
      showPage(pageName);
    }
  });

  // Sidebar toggle (mobile)
  elements.sidebarToggle.addEventListener('click', toggleSidebar);
  elements.mobileMenuOverlay.addEventListener('click', closeSidebar);

  // Theme toggle
  elements.themeToggle.addEventListener('click', toggleTheme);

  // Settings theme tabs
  elements.settingsThemeTabs.forEach(tab => {
    tab.addEventListener('click', () => setTheme(tab.dataset.theme));
  });

  // Modals
  elements.breachModalClose.addEventListener('click', closeBreachModal);
  elements.breachModal.addEventListener('click', (e) => {
    if (e.target === elements.breachModal) closeBreachModal();
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', handleGlobalKeydown);
}

function setupAccessibility() {
  // Ensure all interactive elements have proper labels
}

function initLucideIcons() {
  if (typeof lucide !== 'undefined') {
    lucide.createIcons();
  }
}

// ========================================
// Theme Management
// ========================================
function toggleTheme() {
  const newTheme = theme === 'dark' ? 'light' : 'dark';
  setTheme(newTheme);
}

function setTheme(newTheme) {
  theme = newTheme;
  localStorage.setItem('theme', theme);
  applyTheme(theme);
  updateSettingsThemeTabs();
}

function applyTheme(themeName) {
  document.documentElement.setAttribute('data-theme', themeName);
  const isDark = themeName === 'dark';

  elements.themeIconLight.style.display = isDark ? 'none' : 'inline-block';
  elements.themeIconDark.style.display = isDark ? 'inline-block' : 'none';
  elements.themeToggle.setAttribute('aria-label', `Switch to ${isDark ? 'light' : 'dark'} mode`);

  // Re-initialize lucide icons for new theme (if needed)
  if (typeof lucide !== 'undefined') {
    lucide.createIcons();
  }
}

function updateSettingsThemeTabs() {
  elements.settingsThemeTabs.forEach(tab => {
    const isActive = tab.dataset.theme === theme;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', isActive);
  });
}

// ========================================
// Sidebar Navigation
// ========================================
function toggleSidebar() {
  const isOpen = elements.sidebar.classList.toggle('open');
  elements.mobileMenuOverlay.classList.toggle('show', isOpen);
  elements.sidebarToggle.setAttribute('aria-expanded', isOpen);
}

function closeSidebar() {
  elements.sidebar.classList.remove('open');
  elements.mobileMenuOverlay.classList.remove('show');
  elements.sidebarToggle.setAttribute('aria-expanded', 'false');
}

function showPage(pageName) {
  currentPage = pageName;

  // Update sidebar items
  elements.sidebarItems.forEach(item => {
    const isActive = item.dataset.page === pageName;
    item.classList.toggle('active', isActive);
    item.setAttribute('aria-selected', isActive);
  });

  // Update page title
  const pageTitles = {
    vault: 'Vault',
    generator: 'Generator',
    health: 'Health',
    tools: 'Tools',
    settings: 'Settings',
  };
  elements.pageTitle.textContent = pageTitles[pageName] || 'Password Manager';

  // Show/hide pages
  elements.pages.forEach(page => {
    const isActive = page.id === `page-${pageName}`;
    page.classList.toggle('active', isActive);
    page.hidden = !isActive;
  });

  // Close sidebar on mobile
  closeSidebar();

  // Page-specific initialization
  if (pageName === 'generator') {
    renderGenerator();
  } else if (pageName === 'tools') {
    renderChecker();
  }
}

// ========================================
// Generator Component (Reusable)
// ========================================
function renderGenerator(container = null) {
  const root = container || document.getElementById('generator-root');
  if (!root) return;

  root.innerHTML = `
    <div class="generator">
      <div class="card generator__mode">
        <div class="generator__mode-tabs" role="tablist" aria-label="Generation mode">
          <button role="tab" aria-selected="true" data-mode="password" class="generator__mode-tab" type="button">
            <i data-lucide="key" width="16" height="16"></i>
            Random Password
          </button>
          <button role="tab" aria-selected="false" data-mode="passphrase" class="generator__mode-tab" type="button">
            <i data-lucide="file-text" width="16" height="16"></i>
            Passphrase
          </button>
        </div>

        <!-- Password Options -->
        <div id="gen-password-options" class="generator__options active" role="tabpanel" aria-labelledby="password-tab">
          <div class="generator__options-grid">
            <div class="generator__option-group">
              <label class="form-label" for="gen-length">Length</label>
              <div class="slider-wrapper">
                <input type="range" id="gen-length" class="slider" min="8" max="64" value="${generatorState.passwordOptions.length}" step="1" aria-label="Password length" style="--fill: ${((generatorState.passwordOptions.length - 8) / 56) * 100}%">
                <span id="gen-length-value" class="slider__badge">${generatorState.passwordOptions.length}</span>
              </div>
            </div>

            <fieldset class="generator__option-group generator__option-group--full">
              <legend>Character Types</legend>
              <div class="chip-group" role="group" aria-label="Character types">
                <button type="button" class="chip ${generatorState.passwordOptions.upper ? 'chip--active' : ''}" data-charset="upper" aria-pressed="${generatorState.passwordOptions.upper}">
                  <span class="chip__text">Uppercase</span>
                  <span class="chip__icon" aria-hidden="true"><i data-lucide="check" width="14" height="14"></i></span>
                </button>
                <button type="button" class="chip ${generatorState.passwordOptions.lower ? 'chip--active' : ''}" data-charset="lower" aria-pressed="${generatorState.passwordOptions.lower}">
                  <span class="chip__text">Lowercase</span>
                  <span class="chip__icon" aria-hidden="true"><i data-lucide="check" width="14" height="14"></i></span>
                </button>
                <button type="button" class="chip ${generatorState.passwordOptions.numbers ? 'chip--active' : ''}" data-charset="numbers" aria-pressed="${generatorState.passwordOptions.numbers}">
                  <span class="chip__text">Numbers</span>
                  <span class="chip__icon" aria-hidden="true"><i data-lucide="check" width="14" height="14"></i></span>
                </button>
                <button type="button" class="chip ${generatorState.passwordOptions.symbols ? 'chip--active' : ''}" data-charset="symbols" aria-pressed="${generatorState.passwordOptions.symbols}">
                  <span class="chip__text">Symbols</span>
                  <span class="chip__icon" aria-hidden="true"><i data-lucide="check" width="14" height="14"></i></span>
                </button>
              </div>
            </fieldset>

            <div class="generator__option-group generator__option-group--full">
              <label class="toggle" for="gen-exclude-lookalike">
                <input type="checkbox" class="toggle__input" id="gen-exclude-lookalike" ${generatorState.passwordOptions.excludeLookalike ? 'checked' : ''}>
                <span class="toggle__track"><span class="toggle__thumb"></span></span>
                <span class="toggle__label">Exclude look-alike characters (0/O, 1/l/I/|)</span>
              </label>
            </div>
          </div>
        </div>

        <!-- Passphrase Options -->
        <div id="gen-passphrase-options" class="generator__options" role="tabpanel" aria-labelledby="passphrase-tab" hidden>
          <div class="generator__options-grid">
            <div class="generator__option-group">
              <label class="form-label" for="gen-word-count">Words</label>
              <div class="slider-wrapper">
                <input type="range" id="gen-word-count" class="slider" min="4" max="6" value="${generatorState.passphraseOptions.wordCount}" step="1" aria-label="Number of words" style="--fill: ${((generatorState.passphraseOptions.wordCount - 4) / 2) * 100}%">
                <span id="gen-word-count-value" class="slider__badge">${generatorState.passphraseOptions.wordCount}</span>
              </div>
            </div>

            <div class="generator__option-group">
              <label class="form-label" for="gen-separator">Separator</label>
              <select id="gen-separator" class="form-select">
                <option value="-" ${generatorState.passphraseOptions.separator === '-' ? 'selected' : ''}>- (dash)</option>
                <option value=" " ${generatorState.passphraseOptions.separator === ' ' ? 'selected' : ''}> (space)</option>
                <option value="." ${generatorState.passphraseOptions.separator === '.' ? 'selected' : ''}>. (dot)</option>
                <option value="_" ${generatorState.passphraseOptions.separator === '_' ? 'selected' : ''}>_ (underscore)</option>
              </select>
            </div>

            <div class="generator__option-group generator__option-group--full">
              <legend>Options</legend>
              <div class="chip-group" role="group" aria-label="Passphrase options">
                <button type="button" class="chip ${generatorState.passphraseOptions.capitalize ? 'chip--active' : ''}" data-option="capitalize" aria-pressed="${generatorState.passphraseOptions.capitalize}">
                  <span class="chip__text">Capitalize</span>
                  <span class="chip__icon" aria-hidden="true"><i data-lucide="check" width="14" height="14"></i></span>
                </button>
                <button type="button" class="chip ${generatorState.passphraseOptions.addNumber ? 'chip--active' : ''}" data-option="addNumber" aria-pressed="${generatorState.passphraseOptions.addNumber}">
                  <span class="chip__text">Add Number</span>
                  <span class="chip__icon" aria-hidden="true"><i data-lucide="check" width="14" height="14"></i></span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <button id="gen-generate-btn" class="btn btn--primary generator__generate-btn" type="button">
          <i data-lucide="refresh-cw" width="18" height="18"></i>
          Generate
        </button>
      </div>

      <!-- Result -->
      <div id="gen-result" class="card generator__result">
        <div class="card__header">
          <h3 class="card__title">Generated</h3>
        </div>
        <div class="card__body">
          <div class="generator__result-field">
            <input type="text" id="gen-result-input" class="generator__result-input" readonly placeholder="Click Generate to create a password" aria-describedby="gen-strength-label">
            <button id="gen-copy-btn" class="btn btn--secondary btn--icon-only" type="button" disabled aria-label="Copy to clipboard">
              <i data-lucide="copy" width="18" height="18"></i>
            </button>
          </div>

          <div class="generator__strength" role="group" aria-label="Generated password strength">
            <div class="generator__strength-bar">
              <div id="gen-strength-fill" class="generator__strength-fill" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Strength"></div>
            </div>
            <div id="gen-strength-label" class="generator__strength-label">Generate a password to see strength</div>
          </div>

          <div class="generator__crack-times">
            <div class="generator__crack-time">
              <span class="generator__crack-time-label">Online attack (rate limited)</span>
              <span id="gen-crack-online" class="generator__crack-time-value">—</span>
            </div>
            <div class="generator__crack-time">
              <span class="generator__crack-time-label">Offline attack (GPU rig)</span>
              <span id="gen-crack-offline" class="generator__crack-time-value">—</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  // Cache generator elements
  cacheGeneratorElements(root);
  setupGeneratorEventListeners(root);
  initLucideIcons();
}

function cacheGeneratorElements(root) {
  elements.generator = {
    root,
    modeTabs: root.querySelectorAll('.generator__mode-tab'),
    passwordOptions: document.getElementById('gen-password-options'),
    passphraseOptions: document.getElementById('gen-passphrase-options'),
    lengthSlider: document.getElementById('gen-length'),
    lengthValue: document.getElementById('gen-length-value'),
    charsetChips: root.querySelectorAll('[data-charset]'),
    excludeLookalike: document.getElementById('gen-exclude-lookalike'),
    wordCountSlider: document.getElementById('gen-word-count'),
    wordCountValue: document.getElementById('gen-word-count-value'),
    separatorSelect: document.getElementById('gen-separator'),
    optionChips: root.querySelectorAll('[data-option]'),
    generateBtn: document.getElementById('gen-generate-btn'),
    result: document.getElementById('gen-result'),
    resultInput: document.getElementById('gen-result-input'),
    copyBtn: document.getElementById('gen-copy-btn'),
    strengthFill: document.getElementById('gen-strength-fill'),
    strengthLabel: document.getElementById('gen-strength-label'),
    crackOnline: document.getElementById('gen-crack-online'),
    crackOffline: document.getElementById('gen-crack-offline'),
  };
}

function setupGeneratorEventListeners(root) {
  // Mode tabs
  elements.generator.modeTabs.forEach(tab => {
    tab.addEventListener('click', () => switchGeneratorMode(tab.dataset.mode));
  });

  // Sliders
  elements.generator.lengthSlider.addEventListener('input', (e) => {
    elements.generator.lengthValue.textContent = e.target.value;
    generatorState.passwordOptions.length = parseInt(e.target.value, 10);
    // Update CSS custom property for fill
    const min = 8, max = 64;
    const percent = ((e.target.value - min) / (max - min)) * 100;
    e.target.style.setProperty('--fill', `${percent}%`);
  });

  elements.generator.wordCountSlider.addEventListener('input', (e) => {
    elements.generator.wordCountValue.textContent = e.target.value;
    generatorState.passphraseOptions.wordCount = parseInt(e.target.value, 10);
    // Update CSS custom property for fill
    const min = 4, max = 6;
    const percent = ((e.target.value - min) / (max - min)) * 100;
    e.target.style.setProperty('--fill', `${percent}%`);
  });

  // Character set chips (password mode)
  elements.generator.charsetChips.forEach(chip => {
    chip.addEventListener('click', () => {
      const charset = chip.dataset.charset;
      const isActive = chip.classList.contains('chip--active');

      // Prevent deselecting the last remaining chip
      if (isActive) {
        const activeCount = Array.from(elements.generator.charsetChips).filter(c => c.classList.contains('chip--active')).length;
        if (activeCount <= 1) {
          showToast('At least one character type must be selected', 'warning');
          return;
        }
      }

      chip.classList.toggle('chip--active');
      chip.setAttribute('aria-pressed', !isActive);
      generatorState.passwordOptions[charset] = !isActive;
    });
  });

  // Exclude lookalike toggle
  elements.generator.excludeLookalike.addEventListener('change', (e) => {
    generatorState.passwordOptions.excludeLookalike = e.target.checked;
  });

  // Separator select
  elements.generator.separatorSelect.addEventListener('change', (e) => {
    generatorState.passphraseOptions.separator = e.target.value;
  });

  // Option chips (passphrase mode)
  elements.generator.optionChips.forEach(chip => {
    chip.addEventListener('click', () => {
      const option = chip.dataset.option;
      const isActive = chip.classList.contains('chip--active');
      chip.classList.toggle('chip--active');
      chip.setAttribute('aria-pressed', !isActive);
      generatorState.passphraseOptions[option] = !isActive;
    });
  });

  // Generate button
  elements.generator.generateBtn.addEventListener('click', handleGenerate);

  // Copy button
  elements.generator.copyBtn.addEventListener('click', handleCopyGenerated);
}

function switchGeneratorMode(mode) {
  generatorState.mode = mode;

  elements.generator.modeTabs.forEach(tab => {
    const isActive = tab.dataset.mode === mode;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', isActive);
  });

  elements.generator.passwordOptions.classList.toggle('active', mode === 'password');
  elements.generator.passphraseOptions.classList.toggle('active', mode === 'passphrase');

  elements.generator.passwordOptions.setAttribute('role', mode === 'password' ? 'tabpanel' : 'none');
  elements.generator.passphraseOptions.setAttribute('role', mode === 'passphrase' ? 'tabpanel' : 'none');
}

async function handleGenerate() {
  const mode = generatorState.mode;
  let result;
  let entropy;

  try {
    if (mode === 'password') {
      const options = {
        length: generatorState.passwordOptions.length,
        upper: generatorState.passwordOptions.upper,
        lower: generatorState.passwordOptions.lower,
        numbers: generatorState.passwordOptions.numbers,
        symbols: generatorState.passwordOptions.symbols,
        excludeLookalike: generatorState.passwordOptions.excludeLookalike,
      };

      // Validate at least one option selected
      if (!options.upper && !options.lower && !options.numbers && !options.symbols) {
        showToast('Please select at least one character type', 'error');
        return;
      }

      result = generatePassword(options);
      entropy = estimateEntropy(result, options);
    } else {
      const options = {
        wordCount: generatorState.passphraseOptions.wordCount,
        separator: generatorState.passphraseOptions.separator,
        capitalize: generatorState.passphraseOptions.capitalize,
        addNumber: generatorState.passphraseOptions.addNumber,
      };

      result = generatePassphrase(options);
      entropy = estimatePassphraseEntropy(result, options);
    }

    // Display result
    generatorState.generatedResult = result;
    elements.generator.resultInput.value = result;
    elements.generator.copyBtn.disabled = false;
    elements.generator.result.classList.add('active');

    // Get strength for generated result
    const strength = await getStrength(result);
    generatorState.generatedStrength = strength;
    updateGeneratedStrengthUI(strength, entropy);

    // Trigger confetti for strong passwords
    if (strength.score >= 3 && !strength.common) {
      triggerConfetti();
    }

  } catch (error) {
    showToast('Failed to generate: ' + error.message, 'error');
  }
}

function updateGeneratedStrengthUI(strength, entropy) {
  const width = ((strength.score + 1) / 5) * 100;
  elements.generator.strengthFill.style.width = `${width}%`;
  elements.generator.strengthFill.className = 'generator__strength-fill';
  elements.generator.strengthFill.classList.add(getStrengthClass(strength.score, strength.common));
  elements.generator.strengthFill.setAttribute('aria-valuenow', Math.round(width));

  const label = strength.common ? 'Common password - easily hacked!' : strength.label;
  elements.generator.strengthLabel.textContent = `${label} (${entropy.toFixed(1)} bits)`;
  elements.generator.strengthLabel.className = 'generator__strength-label';
  elements.generator.strengthLabel.classList.add(getStrengthClass(strength.score, strength.common));

  elements.generator.crackOnline.textContent = strength.crackTimes.online;
  elements.generator.crackOffline.textContent = strength.crackTimes.offline;
}

async function handleCopyGenerated() {
  const result = elements.generator.resultInput.value;
  if (!result) return;

  try {
    await navigator.clipboard.writeText(result);
    showToast('Copied to clipboard!', 'success');

    // Auto-clear clipboard after 30 seconds
    setTimeout(async () => {
      try {
        await navigator.clipboard.writeText('');
      } catch (e) {
        // Ignore
      }
    }, 30000);
  } catch (error) {
    showToast('Failed to copy', 'error');
  }
}

// ========================================
// Checker Component (Reusable)
// ========================================
function renderChecker(container = null) {
  const root = container || document.getElementById('checker-root');
  if (!root) return;

  root.innerHTML = `
    <div class="checker">
      <div class="card checker__input-card">
        <div class="checker__input-group">
          <label for="checker-password" class="visually-hidden">Password to check</label>
          <div class="checker__password-field">
            <input
              type="password"
              id="checker-password"
              class="checker__password-input"
              placeholder="Enter password to check..."
              autocomplete="new-password"
              spellcheck="false"
              aria-describedby="checker-strength-label"
            >
            <button
              id="checker-toggle-visibility"
              class="checker__toggle"
              type="button"
              aria-label="Show password"
              aria-pressed="false"
            >
              <i data-lucide="eye" width="20" height="20"></i>
            </button>
          </div>
        </div>

        <div class="checker__strength">
          <div class="checker__strength-bar-container">
            <div id="checker-strength-bar" class="checker__strength-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Strength"></div>
          </div>
          <div id="checker-strength-label" class="checker__strength-label">Enter a password</div>
        </div>

        <div class="checker__crack-times">
          <div class="checker__crack-time">
            <span class="checker__crack-time-label">Online attack (rate limited)</span>
            <span id="checker-crack-online" class="checker__crack-time-value">—</span>
          </div>
          <div class="checker__crack-time">
            <span class="checker__crack-time-label">Offline attack (GPU rig)</span>
            <span id="checker-crack-offline" class="checker__crack-time-value">—</span>
          </div>
        </div>
      </div>

      <div class="card checker__checklist">
        <h3 class="checker__checklist-title">Requirements</h3>
        <div class="checker__checklist-items">
          <div class="checker__checklist-item pending" data-check="length">
            <span class="checker__checklist-icon" aria-hidden="true">⟳</span>
            <span class="checker__checklist-text">At least 12 characters</span>
          </div>
          <div class="checker__checklist-item pending" data-check="notCommon">
            <span class="checker__checklist-icon" aria-hidden="true">⟳</span>
            <span class="checker__checklist-text">Not a common password</span>
          </div>
          <div class="checker__checklist-item pending" data-check="noRepeats">
            <span class="checker__checklist-icon" aria-hidden="true">⟳</span>
            <span class="checker__checklist-text">No repeated patterns (aaa, 123123)</span>
          </div>
          <div class="checker__checklist-item pending" data-check="noKeyboardPatterns">
            <span class="checker__checklist-icon" aria-hidden="true">⟳</span>
            <span class="checker__checklist-text">No keyboard patterns (qwerty, asdf)</span>
          </div>
          <div class="checker__checklist-item pending" data-check="notBreached">
            <span class="checker__checklist-icon" aria-hidden="true">⟳</span>
            <span class="checker__checklist-text">Not found in a data breach</span>
          </div>
        </div>
      </div>

      <div class="card checker__breach">
        <div id="checker-breach-result" class="checker__breach-result pending">
          <span>Checking breach database...</span>
          <button id="checker-breach-explanation" class="checker__breach-explanation" type="button">How does this work?</button>
        </div>
        <div id="checker-breach-count" class="checker__breach-count"></div>
      </div>

      <div class="card checker__tips">
        <h3 class="checker__tips-title">Improvement Tips</h3>
        <div id="checker-tips-container" class="checker__tips-list"></div>
      </div>
    </div>
  `;

  // Cache checker elements
  cacheCheckerElements(root);
  setupCheckerEventListeners(root);
  initLucideIcons();

  // Initialize debounced breach check
  if (!debouncedBreachCheck) {
    debouncedBreachCheck = createDebouncedBreachCheck();
  }
}

function cacheCheckerElements(root) {
  elements.checker = {
    root,
    passwordInput: document.getElementById('checker-password'),
    toggleVisibility: document.getElementById('checker-toggle-visibility'),
    strengthBar: document.getElementById('checker-strength-bar'),
    strengthLabel: document.getElementById('checker-strength-label'),
    crackOnline: document.getElementById('checker-crack-online'),
    crackOffline: document.getElementById('checker-crack-offline'),
    checklistItems: root.querySelectorAll('.checker__checklist-item'),
    breachResult: document.getElementById('checker-breach-result'),
    breachCount: document.getElementById('checker-breach-count'),
    breachExplanation: document.getElementById('checker-breach-explanation'),
    tipsContainer: document.getElementById('checker-tips-container'),
  };
}

function setupCheckerEventListeners(root) {
  elements.checker.passwordInput.addEventListener('input', handleCheckerInput);
  elements.checker.toggleVisibility.addEventListener('click', () => togglePasswordVisibility(elements.checker.toggleVisibility, elements.checker.passwordInput));
  elements.checker.breachExplanation.addEventListener('click', showBreachExplanation);
}

async function handleCheckerInput(e) {
  const password = e.target.value;
  checkerState.password = password;

  // Update strength immediately
  const strength = await getStrength(password);
  checkerState.strength = strength;
  updateCheckerStrengthUI(strength);
  updateCheckerChecklistUI(strength.checklist);

  // Update breach check (debounced)
  if (debouncedBreachCheck) {
    breachCheckPending = true;
    debouncedBreachCheck(password, handleCheckerBreachResult);
  }
}

function updateCheckerStrengthUI(strength) {
  const width = ((strength.score + 1) / 5) * 100;
  elements.checker.strengthBar.style.width = `${width}%`;
  elements.checker.strengthBar.className = 'checker__strength-bar';
  elements.checker.strengthBar.classList.add(getStrengthClass(strength.score, strength.common));
  elements.checker.strengthBar.setAttribute('aria-valuenow', Math.round(width));

  const label = strength.common ? 'Common password - easily hacked!' : strength.label;
  elements.checker.strengthLabel.textContent = label;
  elements.checker.strengthLabel.className = 'checker__strength-label';
  elements.checker.strengthLabel.classList.add(getStrengthClass(strength.score, strength.common));

  elements.checker.crackOnline.textContent = strength.crackTimes.online;
  elements.checker.crackOffline.textContent = strength.crackTimes.offline;

  // Update tips
  updateCheckerTipsUI(strength.feedback);

  // Confetti on strong
  if (strength.score >= 3 && !strength.common) {
    triggerConfetti();
  }
}

function updateCheckerChecklistUI(checklist) {
  const checkMap = {
    length: 0,
    notCommon: 1,
    noRepeats: 2,
    noKeyboardPatterns: 3,
    notBreached: 4,
  };

  Object.entries(checklist).forEach(([key, passed]) => {
    const index = checkMap[key];
    const item = elements.checker.checklistItems[index];
    if (!item) return;

    const icon = item.querySelector('.checker__checklist-icon');
    item.classList.remove('passed', 'failed', 'pending');

    if (passed === true) {
      item.classList.add('passed');
      if (icon) icon.textContent = '✓';
    } else if (passed === false) {
      item.classList.add('failed');
      if (icon) icon.textContent = '✗';
    } else {
      item.classList.add('pending');
      if (icon) icon.textContent = '⟳';
    }
  });
}

function handleCheckerBreachResult(result) {
  breachCheckPending = false;

  // Update checklist
  const breachItem = elements.checker.checklistItems[4];
  if (breachItem) {
    const icon = breachItem.querySelector('.checker__checklist-icon');
    breachItem.classList.remove('passed', 'failed', 'pending');

    if (result.error) {
      breachItem.classList.add('pending');
      if (icon) icon.textContent = '!';
    } else if (result.breached) {
      breachItem.classList.add('failed');
      if (icon) icon.textContent = '✗';
    } else {
      breachItem.classList.add('passed');
      if (icon) icon.textContent = '✓';
    }
  }

  // Update breach result display
  if (result.error) {
    elements.checker.breachResult.textContent = 'Check unavailable';
    elements.checker.breachResult.className = 'checker__breach-result error';
    elements.checker.breachCount.textContent = '';
  } else if (result.breached) {
    elements.checker.breachResult.textContent = 'Found in known breaches';
    elements.checker.breachResult.className = 'checker__breach-result breached';
    elements.checker.breachCount.textContent = `${result.count.toLocaleString()} known occurrences`;
  } else {
    elements.checker.breachResult.textContent = 'Not found in known breaches';
    elements.checker.breachResult.className = 'checker__breach-result safe';
    elements.checker.breachCount.textContent = '';
  }
}

function updateCheckerTipsUI(feedback) {
  const tips = getTips(feedback);
  elements.checker.tipsContainer.innerHTML = '';

  if (tips.length === 0) {
    elements.checker.tipsContainer.innerHTML = '<div class="checker__no-tips">Great! No obvious improvements needed.</div>';
    return;
  }

  tips.forEach(tip => {
    const li = document.createElement('li');
    li.className = 'checker__tip';
    li.textContent = tip;
    elements.checker.tipsContainer.appendChild(li);
  });
}

function showBreachExplanation() {
  elements.breachModalBody.innerHTML = getKAnonymityExplanation();
  elements.breachModal.classList.add('show');
  elements.breachModal.hidden = false;
  elements.breachModalClose.focus();

  if (typeof lucide !== 'undefined') {
    lucide.createIcons();
  }
}

function closeBreachModal() {
  elements.breachModal.classList.remove('show');
  setTimeout(() => {
    elements.breachModal.hidden = true;
  }, 200);
}

// ========================================
// Toast Notifications
// ========================================

export function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');

  const icons = {
    success: 'check-circle-2',
    error: 'alert-circle',
    warning: 'alert-triangle',
    info: 'info',
  };

  toast.innerHTML = `
    <i data-lucide="${icons[type]}" class="toast__icon" width="20" height="20" aria-hidden="true"></i>
    <span class="toast__message">${escapeHtml(message)}</span>
    <button class="toast__close" aria-label="Dismiss" type="button">
      <i data-lucide="x" width="16" height="16"></i>
    </button>
  `;

  elements.toastContainer.appendChild(toast);

  // Initialize lucide for new toast
  if (typeof lucide !== 'undefined') {
    lucide.createIcons();
  }

  // Close button
  toast.querySelector('.toast__close').addEventListener('click', () => removeToast(toast));

  // Auto-remove after 4 seconds
  setTimeout(() => removeToast(toast), 4000);
}

function removeToast(toast) {
  toast.classList.add('removing');
  toast.addEventListener('animationend', () => toast.remove());
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ========================================
// Confetti
// ========================================
function triggerConfetti() {
  if (confettiInterval) return;

  const colors = ['#58a6ff', '#a371f7', '#3fb950', '#d29922', '#f85149'];
  const container = document.getElementById('confetti-container');
  if (!container) return;

  confettiInterval = setInterval(() => {
    const confetti = document.createElement('div');
    confetti.className = 'confetti';
    confetti.style.left = `${Math.random() * 100}%`;
    confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
    confetti.style.animationDuration = `${2 + Math.random() * 2}s`;
    container.appendChild(confetti);

    setTimeout(() => confetti.remove(), 4000);
  }, 50);

  setTimeout(() => {
    clearInterval(confettiInterval);
    confettiInterval = null;
  }, 1000);
}

// ========================================
// Utility Functions
// ========================================
function getStrengthClass(score, common) {
  if (common || score === 0) return 'weak';
  if (score === 1) return 'weak';
  if (score === 2) return 'fair';
  if (score === 3) return 'good';
  return 'strong';
}

function togglePasswordVisibility(toggleBtn, input) {
  const isPassword = input.type === 'password';
  input.type = isPassword ? 'text' : 'password';

  // Lucide replaces <i> with <svg>, so replace innerHTML instead of querying
  toggleBtn.innerHTML = `<i data-lucide="${isPassword ? 'eye-off' : 'eye'}" width="20" height="20"></i>`;
  if (typeof lucide !== 'undefined') {
    lucide.createIcons();
  }

  toggleBtn.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
  toggleBtn.setAttribute('aria-pressed', isPassword);
}

function handleGlobalKeydown(e) {
  // Escape to close modals
  if (e.key === 'Escape') {
    if (!elements.breachModal.hidden) closeBreachModal();
    if (elements.sidebar.classList.contains('open')) closeSidebar();
  }

  // Ctrl/Cmd + Enter to generate (when on generator page)
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && currentPage === 'generator') {
    handleGenerate();
  }
}

// ========================================
// Public API for embedding components
// ========================================
export function mountGenerator(container) {
  renderGenerator(container);
}

export function mountChecker(container) {
  renderChecker(container);
}

export function getGeneratorState() {
  return { ...generatorState };
}

export function getCheckerState() {
  return { ...checkerState };
}



