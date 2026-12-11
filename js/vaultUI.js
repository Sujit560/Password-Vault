/**
 * Vault UI Module - Handles vault page functionality
 * Connects vault.js (crypto) and storage.js (IndexedDB) to the UI
 */

import {
  createVault,
  unlockVault,
  saveVault,
  lockVault,
  getDecryptedVault,
  setDecryptedVault,
  getCryptoKey,
  isUnlocked,
  validateMasterPassword,
  generateEntryId,
  createEntry,
  getFailedAttemptsInfo,
  resetFailedAttempts
} from './vault.js';

import {
  initDB,
  saveVault as storageSaveVault,
  loadVault,
  vaultExists,
  deleteVault
} from './storage.js';

import { getStrength } from './strength.js';
import { generatePassword, generatePassphrase } from './generator.js';
import { showToast } from './ui.js';

// ========================================
// State
// ========================================
let autoLockTimer = null;
const AUTO_LOCK_MS = 5 * 60 * 1000; // 5 minutes
let selectedEntryId = null;
let vaultEntries = [];
let revealTimers = new Map(); // Track reveal timers for cleanup
let isLocking = false; // Guard for lock button
let isSavingEntry = false; // Guard for entry form submit

// DOM Elements cache
let elements = {};

// ========================================
// Initialization
// ========================================
export async function initVaultUI() {
  cacheElements();
  setupEventListeners();
  await checkVaultAndShowLockScreen();
  startAutoLockTimer();
  resetAutoLockTimer();
}

function cacheElements() {
  elements = {
    // Lock screen
    lockScreen: document.getElementById('lock-screen'),
    lockForm: document.getElementById('lock-form'),
    masterPassword: document.getElementById('master-password'),
    lockToggleVisibility: document.getElementById('lock-toggle-visibility'),
    lockError: document.getElementById('lock-error'),
    lockTitle: document.getElementById('lock-title'),
    lockSubtitle: document.querySelector('.lock-screen__subtitle'),

    // App shell
    appShell: document.getElementById('app-shell'),
    lockBtn: document.getElementById('lock-btn'),

    // Vault
    vaultSearch: document.getElementById('vault-search'),
    vaultFilterFavorites: document.getElementById('vault-filter-favorites'),
    vaultAddBtn: document.getElementById('vault-add-btn'),
    vaultEmptyAdd: document.getElementById('vault-empty-add'),
    vaultList: document.getElementById('vault-list'),
    vaultEmpty: document.getElementById('vault-empty'),
    vaultCount: document.getElementById('vault-count'),
    vaultDetailEmpty: document.getElementById('vault-detail-empty'),
    vaultDetailContent: document.getElementById('vault-detail-content'),

    // Entry detail
    detailAvatar: document.getElementById('detail-avatar'),
    detailTitle: document.getElementById('detail-title'),
    detailUsername: document.getElementById('detail-username'),
    detailFieldUsername: document.getElementById('detail-field-username'),
    detailFieldPassword: document.getElementById('detail-field-password'),
    detailFieldUrl: document.getElementById('detail-field-url'),
    detailStrength: document.getElementById('detail-strength'),
    detailBreach: document.getElementById('detail-breach'),
    detail2fa: document.getElementById('detail-2fa'),
    detailNotes: document.getElementById('detail-notes'),
    detailUpdated: document.getElementById('detail-updated'),

    // Modals
    entryModal: document.getElementById('entry-modal'),
    entryModalClose: document.getElementById('entry-modal-close'),
    entryModalEdit: document.getElementById('detail-edit-btn'),
    entryModalDelete: document.getElementById('detail-delete-btn'),
    entryFormModal: document.getElementById('entry-form-modal'),
    entryFormClose: document.getElementById('entry-form-close'),
    entryFormCancel: document.getElementById('entry-form-cancel'),
    entryForm: document.getElementById('entry-form'),
    entryFormTitle: document.getElementById('entry-form-title'),

    // Entry form fields
    entryTitle: document.getElementById('entry-title'),
    entryCategory: document.getElementById('entry-category'),
    entryUsername: document.getElementById('entry-username'),
    entryPassword: document.getElementById('entry-password'),
    entryPasswordToggle: document.getElementById('entry-password-toggle'),
    entryUrl: document.getElementById('entry-url'),
    entryNotes: document.getElementById('entry-notes'),
    entryFavorite: document.getElementById('entry-favorite'),
    // Entry generator fields
    entryGenLength: document.getElementById('entry-gen-length'),
    entryGenLengthValue: document.getElementById('entry-gen-length-value'),
    entryGenChips: document.querySelectorAll('#entry-generator [data-charset]'),
    entryGenGenerateBtn: document.getElementById('entry-gen-generate'),
    entryStrength: document.getElementById('entry-strength'),

    // Toast container
    toastContainer: document.getElementById('toast-container'),
  };
}

function setupEventListeners() {
  // Lock screen
  elements.lockForm.addEventListener('submit', handleLockSubmit);
  elements.lockToggleVisibility.addEventListener('click', () => togglePasswordVisibility(elements.lockToggleVisibility, elements.masterPassword));

  // Lock button
  elements.lockBtn.addEventListener('click', handleLockVault);

  // Vault search
  elements.vaultSearch.addEventListener('input', filterVaultEntries);
  if (elements.vaultFilterFavorites) {
    elements.vaultFilterFavorites.addEventListener('change', filterVaultEntries);
  }

  // Add entry
  elements.vaultAddBtn.addEventListener('click', () => openEntryFormModal());
  elements.vaultEmptyAdd.addEventListener('click', () => openEntryFormModal());

  // Entry form
  elements.entryForm.addEventListener('submit', handleEntryFormSubmit);
  elements.entryFormClose.addEventListener('click', closeEntryFormModal);
  elements.entryFormCancel.addEventListener('click', closeEntryFormModal);
  elements.entryFormModal.addEventListener('click', (e) => {
      if (e.target.classList.contains('modal__overlay')) closeEntryFormModal();
  });
  elements.entryFormModal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeEntryFormModal();
  });
  elements.entryPasswordToggle.addEventListener('click', () => togglePasswordVisibility(elements.entryPasswordToggle, elements.entryPassword));

  // Entry generator
  if (elements.entryGenLength) {
    elements.entryGenLength.addEventListener('input', (e) => {
      elements.entryGenLengthValue.textContent = e.target.value;
      const min = 8, max = 64;
      const percent = ((e.target.value - min) / (max - min)) * 100;
      e.target.style.setProperty('--fill', `${percent}%`);
    });
  }
  if (elements.entryGenChips) {
    elements.entryGenChips.forEach(chip => {
      chip.addEventListener('click', () => {
        const charset = chip.dataset.charset;
        const isActive = chip.classList.contains('chip--active');
        if (isActive) {
          const activeCount = Array.from(elements.entryGenChips).filter(c => c.classList.contains('chip--active')).length;
          if (activeCount <= 1) {
            showToast('At least one character type must be selected', 'warning');
            return;
          }
        }
        chip.classList.toggle('chip--active');
        chip.setAttribute('aria-pressed', !isActive);
      });
    });
  }
  if (elements.entryGenGenerateBtn) {
    elements.entryGenGenerateBtn.addEventListener('click', handleEntryGeneratePassword);
  }

  // Validation: clear errors on input
  elements.entryTitle.addEventListener('input', () => clearFieldError('entry-title'));
  elements.entryUsername.addEventListener('input', () => clearFieldError('entry-username'));
    elements.entryPassword.addEventListener('input', async () => {
    clearFieldError('entry-password');
    const pwd = elements.entryPassword.value;
    if (!pwd) {
      renderEntryFormStrengthMeter(null, '');
      return;
    }
    const strength = await getStrength(pwd);
    renderEntryFormStrengthMeter(strength, pwd);
  });

  elements.entryUrl.addEventListener('input', () => clearFieldError('entry-url'));

  // Validation: validate on blur
  elements.entryUsername.addEventListener('blur', () => validateUsernameField());
  elements.entryUrl.addEventListener('blur', () => validateUrlField());

  // Entry detail modal
  elements.entryModalClose.addEventListener('click', closeEntryModal);
    elements.entryModal.addEventListener('click', (e) => {
    if (e.target.classList.contains('modal__overlay')) closeEntryModal();
  });

  elements.entryModalEdit.addEventListener('click', () => {
    closeEntryModal();
    openEntryFormModal(vaultEntries.find(e => e.id === selectedEntryId));
  });
  elements.entryModalDelete.addEventListener('click', handleDeleteEntry);

  // Vault list event delegation (click + keyboard)
  elements.vaultList.addEventListener('click', (e) => {
    const entryEl = e.target.closest('.vault__entry');
    if (entryEl) selectVaultEntry(entryEl.dataset.id);
  });
  elements.vaultList.addEventListener('keydown', (e) => {
    const entryEl = e.target.closest('.vault__entry');
    if (entryEl && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      selectVaultEntry(entryEl.dataset.id);
    }
  });

  // Copy buttons in detail pane (using event delegation)
  elements.vaultDetailContent.addEventListener('click', handleDetailAction);

  // Auto-lock on activity
  ['mousedown', 'keydown', 'touchstart', 'scroll'].forEach(event => {
    document.addEventListener(event, resetAutoLockTimer, { passive: true });
  });

  // Page visibility change
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      // Don't lock immediately on tab switch, just reset timer
    } else {
      resetAutoLockTimer();
    }
  });

  // Listen for health page fix entry event
  window.addEventListener('health-fix-entry', (e) => {
    const entryId = e.detail?.entryId;
    if (entryId) {
      const entry = vaultEntries.find(e => e.id === entryId);
      if (entry) {
        // Switch to vault page if not already there
              window.dispatchEvent(new CustomEvent('navigate-page', { detail: { pageName: 'vault' } }));

        // Open entry form in edit mode
        openEntryFormModal(entry);
      }
    }
  });
}

// ========================================
// Vault Initialization & Lock Screen
// ========================================
async function checkVaultAndShowLockScreen() {
  const exists = await vaultExists();

  if (!exists) {
    // First run - show "Create master password"
    showCreateMasterPasswordScreen();
  } else {
    // Existing vault - show "Unlock vault"
    showUnlockScreen();
  }
}

function showCreateMasterPasswordScreen() {
  elements.lockTitle.textContent = 'Create Master Password';
  elements.lockSubtitle.textContent = 'Set a strong master password to encrypt your vault. This password cannot be recovered if forgotten.';
  elements.lockForm.querySelector('button[type="submit"]').innerHTML = '<i data-lucide="shield" width="18" height="18"></i> Create Vault';
  elements.lockError.textContent = '';
  elements.lockError.classList.remove('show');
  elements.masterPassword.value = '';
  elements.masterPassword.placeholder = 'Enter master password (min 12 chars)';
  elements.masterPassword.setAttribute('aria-describedby', 'lock-error');

  // Add confirm password field if not exists
  if (!document.getElementById('master-password-confirm')) {
    const confirmWrapper = document.createElement('div');
    confirmWrapper.className = 'lock-screen__input-wrapper';
    confirmWrapper.innerHTML = `
      <label for="master-password-confirm" class="lock-screen__label">Confirm Master Password</label>
      <input
        type="password"
        id="master-password-confirm"
        class="lock-screen__input"
        placeholder="Confirm master password"
        autocomplete="new-password"
        spellcheck="false"
        required
        aria-describedby="lock-error"
      >
    `;
    elements.masterPassword.parentElement.parentElement.insertBefore(confirmWrapper, elements.masterPassword.parentElement.nextSibling);

    // Add show/hide toggle for confirm
    const confirmInput = document.getElementById('master-password-confirm');
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'lock-screen__toggle';
    toggleBtn.setAttribute('aria-label', 'Show password');
    toggleBtn.setAttribute('aria-pressed', 'false');
    toggleBtn.innerHTML = '<i data-lucide="eye" width="20" height="20"></i>';
    toggleBtn.addEventListener('click', () => togglePasswordVisibility(toggleBtn, confirmInput));
    confirmInput.parentElement.appendChild(toggleBtn);
  }

  elements.lockScreen.classList.add('show');
  elements.appShell.hidden = true;
  setTimeout(() => elements.masterPassword.focus(), 300);

  if (typeof lucide !== 'undefined') lucide.createIcons();
}

function showUnlockScreen() {
  elements.lockTitle.textContent = 'Unlock Vault';
  elements.lockSubtitle.textContent = 'Enter your master password to access your vault';
  elements.lockForm.querySelector('button[type="submit"]').innerHTML = '<i data-lucide="unlock" width="18" height="18"></i> Unlock';
  elements.lockError.textContent = '';
  elements.lockError.classList.remove('show');
  elements.masterPassword.value = '';
  elements.masterPassword.placeholder = 'Enter master password';

  // Remove confirm password field if exists
  const confirmWrapper = document.getElementById('master-password-confirm')?.parentElement;
  if (confirmWrapper) confirmWrapper.remove();

  elements.lockScreen.classList.add('show');
  elements.appShell.hidden = true;
  setTimeout(() => elements.masterPassword.focus(), 300);
}

async function handleLockSubmit(e) {
  e.preventDefault();
  const password = elements.masterPassword.value;
  const confirmPassword = document.getElementById('master-password-confirm')?.value;

  if (!password) {
    showLockError('Please enter your master password');
    return;
  }

  // If creating new vault, validate and confirm
  const isCreate = elements.lockTitle.textContent === 'Create Master Password';
  if (isCreate) {
    if (password !== confirmPassword) {
      showLockError('Passwords do not match');
      return;
    }

    const validation = await validateMasterPassword(password);
    if (!validation.valid) {
      showLockError(validation.message);
      return;
    }

    await createNewVault(password);
  } else {
    await unlockExistingVault(password);
  }
}

async function createNewVault(password) {
  try {
    // Show loading state
    const submitBtn = elements.lockForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i data-lucide="loader" width="18" height="18" style="animation: spin 1s linear infinite;"></i> Creating...';

    const vaultPackage = await createVault(password);
    await storageSaveVault(vaultPackage);

    // Unlock the vault to load key/salt into memory
    const vault = await unlockVault(password, vaultPackage);
    setDecryptedVault(vault);

    // Vault created and unlocked successfully
    hideLockScreen();
    showToast('Vault created successfully', 'success');
    renderVaultList();
    updateVaultCount();
    window.dispatchEvent(new CustomEvent('vault-unlocked'));

  } catch (error) {
    showLockError('Failed to create vault: ' + error.message);
  } finally {
    const submitBtn = elements.lockForm.querySelector('button[type="submit"]');
    submitBtn.disabled = false;
    submitBtn.innerHTML = '<i data-lucide="shield" width="18" height="18"></i> Create Vault';
  }
}

async function unlockExistingVault(password) {
  try {
    const submitBtn = elements.lockForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i data-lucide="loader" width="18" height="18" style="animation: spin 1s linear infinite;"></i> Unlocking...';

    const storedVault = await loadVault();
    if (!storedVault) {
      throw new Error('No vault found');
    }

    const vault = await unlockVault(password, storedVault);
    setDecryptedVault(vault);

    hideLockScreen();
    showToast('Vault unlocked', 'success');
    renderVaultList();
    updateVaultCount();
    window.dispatchEvent(new CustomEvent('vault-unlocked'));

  } catch (error) {
    const info = getFailedAttemptsInfo();
    if (error.message.includes('Too many failed attempts')) {
      showLockError(error.message);
    } else {
      showLockError('Incorrect master password');
    }
  } finally {
    const submitBtn = elements.lockForm.querySelector('button[type="submit"]');
    submitBtn.disabled = false;
    submitBtn.innerHTML = '<i data-lucide="unlock" width="18" height="18"></i> Unlock';
  }
}

function showLockError(message) {
  elements.lockError.textContent = message;
  elements.lockError.classList.add('show');
  elements.masterPassword.focus();
}

function hideLockScreen() {
  elements.lockScreen.classList.remove('show');
  setTimeout(() => {
    elements.lockScreen.hidden = true;
    elements.appShell.hidden = false;
  }, 200);
}

/**
 * Show lock screen in Unlock mode - single function used by Lock button and auto-lock.
 * Clears all vault state, hides app shell, shows lock screen with empty focused password field.
 */
function showLockScreen() {
  // Clear in-memory vault state
  lockVault();
  vaultEntries = [];
  selectedEntryId = null;

  // Clear all reveal timers
  revealTimers.forEach((timer, key) => {
    clearTimeout(timer);
  });
  revealTimers.clear();

  // Clear DOM: entry list, detail panel, forms, revealed passwords
  elements.vaultList.innerHTML = '';
  elements.vaultDetailContent.hidden = true;
  elements.vaultDetailEmpty.hidden = false;
  updateVaultCount();

  // Close any open modals
  closeEntryFormModal();
  closeEntryModal();

  // Hide app shell (sidebar and pages) with hidden attribute
  elements.appShell.hidden = true;

  // Show lock screen in Unlock mode (vault exists in IndexedDB)
  showUnlockScreen();

  // Reset active page to Vault for next unlock - dispatch event to ui.js
  window.dispatchEvent(new CustomEvent('navigate-page', { detail: { pageName: 'vault' } }));

  showToast('Vault locked', 'info');
  window.dispatchEvent(new CustomEvent('vault-locked'));
}

// ========================================
// Auto-Lock
// ========================================
function startAutoLockTimer() {
  autoLockTimer = setTimeout(showLockScreen, AUTO_LOCK_MS);
}

function resetAutoLockTimer() {
  if (isUnlocked()) {
    clearTimeout(autoLockTimer);
    startAutoLockTimer();
  }
}

async function handleLockVault() {
  // Guard against double-clicks
  if (isLocking) return;
  isLocking = true;

  // Save vault before locking
  const vault = getDecryptedVault();
  if (vault) {
    try {
      const vaultPackage = await saveVault(vault);
      await storageSaveVault(vaultPackage);
    } catch (error) {
      console.error('Failed to save vault on lock:', error);
    }
  }

  showLockScreen();
  isLocking = false;
}

// ========================================
// Vault List Rendering
// ========================================
function renderVaultList() {
  const vault = getDecryptedVault();
  if (!vault || !vault.entries) {
    vaultEntries = [];
    elements.vaultList.innerHTML = '';
    elements.vaultEmpty.style.display = 'flex';
    return;
  }

  vaultEntries = vault.entries;
  renderFilteredEntries(vaultEntries);
  updateVaultCount();
}

function renderFilteredEntries(entries) {
  elements.vaultList.innerHTML = '';

  if (entries.length === 0) {
    elements.vaultEmpty.style.display = 'flex';
    return;
  }

  elements.vaultEmpty.style.display = 'none';

  entries.forEach(entry => {
    const div = document.createElement('div');
    div.className = 'vault__entry';
    div.dataset.id = entry.id;
    div.setAttribute('role', 'option');
    div.setAttribute('aria-selected', 'false');
    div.setAttribute('tabindex', '0');

    const letter = entry.title.charAt(0).toUpperCase();
    const colors = ['#58a6ff', '#a371f7', '#3fb950', '#d29922', '#f85149', '#8b949e'];
    const color = colors[entry.id.charCodeAt(0) % colors.length];

    div.innerHTML = `
      <div class="vault__entry-avatar" style="background: ${color};" aria-hidden="true">${letter}</div>
      <div class="vault__entry-info">
        <div class="vault__entry-title">${escapeHtml(entry.title)}</div>
        <div class="vault__entry-username">${escapeHtml(entry.username || 'No username')}</div>
      </div>
      ${entry.favorite ? '<i data-lucide="star" width="16" height="16" style="color: var(--color-warning); margin-left: auto;" aria-hidden="true"></i>' : ''}
    `;

    elements.vaultList.appendChild(div);
  });

  if (typeof lucide !== 'undefined') lucide.createIcons();
}

function filterVaultEntries() {
  const query = elements.vaultSearch.value.toLowerCase().trim();
  const entries = elements.vaultList.querySelectorAll('.vault__entry');
  let visibleCount = 0;

  entries.forEach(entry => {
    const entryData = vaultEntries.find(e => e.id === entry.dataset.id);
    if (!entryData) {
      entry.style.display = 'none';
      return;
    }

    const title = entryData.title.toLowerCase();
    const username = (entryData.username || '').toLowerCase();
    const url = (entryData.url || '').toLowerCase();
    const matchesQuery = title.includes(query) || username.includes(query) || url.includes(query);
    const matchesFavorite = !elements.vaultFilterFavorites || elements.vaultFilterFavorites.checked === false || entryData.favorite;

    const matches = matchesQuery && matchesFavorite;
    entry.style.display = matches ? 'flex' : 'none';
    if (matches) visibleCount++;
  });

  elements.vaultCount.textContent = `${visibleCount} item${visibleCount !== 1 ? 's' : ''}`;
  elements.vaultEmpty.style.display = visibleCount === 0 ? 'flex' : 'none';
}

function selectVaultEntry(entryId) {
  selectedEntryId = entryId;

  // Update visual selection
  elements.vaultList.querySelectorAll('.vault__entry').forEach(entry => {
    const isSelected = entry.dataset.id === entryId;
    entry.classList.toggle('active', isSelected);
    entry.setAttribute('aria-selected', isSelected);
  });

  // Show detail pane
  const entry = vaultEntries.find(e => e.id === entryId);
  if (entry) {
    renderEntryDetail(entry);
    elements.vaultDetailEmpty.hidden = true;
    elements.vaultDetailContent.hidden = false;
  }
}

function updateVaultCount() {
  const count = vaultEntries.length;
  elements.vaultCount.textContent = `${count} item${count !== 1 ? 's' : ''}`;
  elements.vaultEmpty.style.display = count === 0 ? 'flex' : 'none';
}

// ========================================
// Entry Detail Rendering
// ========================================
function renderEntryDetail(entry) {
  // Update avatar
  const letter = entry.title.charAt(0).toUpperCase();
  const colors = ['#58a6ff', '#a371f7', '#3fb950', '#d29922', '#f85149', '#8b949e'];
  const color = colors[entry.id.charCodeAt(0) % colors.length];

  elements.detailAvatar.textContent = letter;
  elements.detailAvatar.style.background = color;

  // Update title and meta
  elements.detailTitle.textContent = entry.title;
  elements.detailUsername.textContent = entry.username || 'No username';
  elements.detailFieldUsername.textContent = entry.username || 'No username';
  elements.detailFieldPassword.textContent = '••••••••••••';
  elements.detailFieldPassword.dataset.password = entry.password || '';
  elements.detailFieldPassword.dataset.revealed = 'false';

  // URL - render as anchor only for http/https
  elements.detailFieldUrl.dataset.url = entry.url || '';
  if (entry.url) {
    try {
      const url = new URL(entry.url);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        elements.detailFieldUrl.innerHTML = '';
        const link = document.createElement('a');
        link.href = entry.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = entry.url;
        link.style.color = 'var(--color-accent)';
        link.style.textDecoration = 'underline';
        elements.detailFieldUrl.appendChild(link);
      } else {
        elements.detailFieldUrl.textContent = entry.url;
      }
    } catch {
      elements.detailFieldUrl.textContent = entry.url;
    }
  } else {
    elements.detailFieldUrl.textContent = 'No URL';
  }

  // Updated time
  const updatedDate = new Date(entry.updatedAt || entry.createdAt);
  elements.detailUpdated.textContent = `Updated ${formatRelativeTime(updatedDate)}`;

  // Notes
  elements.detailNotes.textContent = entry.notes || 'No notes';

  // Strength meter
  renderStrengthMeter(entry.password || '', elements.detailStrength);

  // Breach status (placeholder - would need async check)
  elements.detailBreach.textContent = 'Not checked';
  elements.detailBreach.style.color = 'var(--color-text-muted)';

  // 2FA status
  elements.detail2fa.textContent = 'Not configured';
  elements.detail2fa.style.color = 'var(--color-text-muted)';

  // Update copy/reveal buttons
}

function renderStrengthMeter(password, container) {
  if (!password) {
    container.innerHTML = '<span style="color: var(--color-text-muted);">No password</span>';
    return;
  }

  // Use zxcvbn synchronously if available
  if (window.zxcvbn) {
    const result = window.zxcvbn(password);
    const score = result.score; // 0-4
    const labels = ['Weak', 'Fair', 'Good', 'Strong', 'Very Strong'];
    const colors = [
      'var(--color-strength-weak)',
      'var(--color-strength-fair)',
      'var(--color-strength-good)',
      'var(--color-strength-strong)',
      'var(--color-strength-strong)'
    ];

    const width = ((score + 1) / 5) * 100;
    container.innerHTML = `
      <div style="display: flex; align-items: center; gap: 8px;">
        <div style="flex: 1; height: 6px; background: var(--color-bg-tertiary); border-radius: var(--radius-full); overflow: hidden;">
          <div style="width: ${width}%; height: 100%; background: ${colors[score]}; border-radius: var(--radius-full); transition: width 0.5s ease;"></div>
        </div>
        <span style="font-size: var(--font-size-sm); font-weight: 600; color: ${colors[score]}; min-width: 80px; text-align: right;">${labels[score]}</span>
      </div>
    `;
  } else {
    container.innerHTML = '<span style="color: var(--color-text-muted);">Loading...</span>';
  }
}

function updateDetailActionButtons() {
  // Username copy
  const usernameCopyBtn = elements.vaultDetailContent.querySelector('[aria-label="Copy username"]');
  if (usernameCopyBtn) {
    usernameCopyBtn.onclick = () => copyToClipboard(elements.detailFieldUsername.textContent, 'Username copied');
  }

  // Username reveal
  const usernameRevealBtn = elements.vaultDetailContent.querySelector('[aria-label="Reveal username"]');
  if (usernameRevealBtn) {
    usernameRevealBtn.onclick = () => toggleReveal(elements.detailFieldUsername, usernameRevealBtn);
  }

  // Password copy
  const passwordCopyBtn = elements.vaultDetailContent.querySelector('[aria-label="Copy password"]');
  if (passwordCopyBtn) {
    passwordCopyBtn.onclick = () => copyToClipboard(elements.detailFieldPassword.dataset.password, 'Password copied');
  }

  // Password reveal
  const passwordRevealBtn = elements.vaultDetailContent.querySelector('[aria-label="Reveal password"]');
  if (passwordRevealBtn) {
    passwordRevealBtn.onclick = () => toggleReveal(elements.detailFieldPassword, passwordRevealBtn, true);
  }

  // URL actions - only create anchor for http/https
  const urlOpenBtn = elements.vaultDetailContent.querySelector('[aria-label="Open URL"]');
  const urlValue = elements.detailFieldUrl.dataset.url;
  if (urlOpenBtn && urlValue) {
    try {
      const url = new URL(urlValue);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        urlOpenBtn.onclick = () => window.open(urlValue, '_blank', 'noopener,noreferrer');
      } else {
        urlOpenBtn.onclick = null;
        urlOpenBtn.setAttribute('disabled', '');
        urlOpenBtn.setAttribute('aria-disabled', 'true');
      }
    } catch {
      urlOpenBtn.onclick = null;
      urlOpenBtn.setAttribute('disabled', '');
      urlOpenBtn.setAttribute('aria-disabled', 'true');
    }
  }

  const urlCopyBtn = elements.vaultDetailContent.querySelector('[aria-label="Copy URL"]');
  if (urlCopyBtn) {
    urlCopyBtn.onclick = () => copyToClipboard(urlValue, 'URL copied');
  }
}

async function handleDetailAction(e) {
  const button = e.target.closest('button');
  if (!button) return;

  const action = button.getAttribute('aria-label');
  if (!action) return;

  const entry = vaultEntries.find(e => e.id === selectedEntryId);
  if (!entry) return;

  switch (action) {
    case 'Copy username':
      await copyToClipboard(entry.username, 'Username copied');
      break;
    case 'Reveal username':
      toggleReveal(elements.detailFieldUsername, button);
      break;
    case 'Copy password':
      await copyToClipboard(entry.password, 'Password copied');
      break;
    case 'Reveal password':
      toggleReveal(elements.detailFieldPassword, button, true);
      break;
    case 'Open URL':
      if (entry.url) window.open(entry.url, '_blank', 'noopener,noreferrer');
      break;
    case 'Copy URL':
      await copyToClipboard(entry.url, 'URL copied');
      break;
  }
}

function toggleReveal(fieldElement, button, isPassword = false) {
  const isRevealed = fieldElement.dataset.revealed === 'true';
  const originalValue = isPassword ? fieldElement.dataset.password : fieldElement.textContent;
  const timerKey = `${fieldElement.id}-${isPassword ? 'password' : 'username'}`;

  // Clear any existing timer for this field
  if (revealTimers.has(timerKey)) {
    clearTimeout(revealTimers.get(timerKey));
    revealTimers.delete(timerKey);
  }

  if (isRevealed) {
    fieldElement.textContent = isPassword ? '••••••••••••' : originalValue;
    fieldElement.dataset.revealed = 'false';
    button.innerHTML = '<i data-lucide="eye" width="16" height="16"></i>';
    button.setAttribute('aria-label', isPassword ? 'Reveal password' : 'Reveal username');
  } else {
    fieldElement.textContent = originalValue;
    fieldElement.dataset.revealed = 'true';
    button.innerHTML = '<i data-lucide="eye-off" width="16" height="16"></i>';
    button.setAttribute('aria-label', isPassword ? 'Hide password' : 'Hide username');

    // Auto-hide after 15 seconds for password
    if (isPassword) {
      const timer = setTimeout(() => {
        if (fieldElement.dataset.revealed === 'true') {
          fieldElement.textContent = '••••••••••••';
          fieldElement.dataset.revealed = 'false';
          button.innerHTML = '<i data-lucide="eye" width="16" height="16"></i>';
          button.setAttribute('aria-label', 'Reveal password');
          if (typeof lucide !== 'undefined') lucide.createIcons();
        }
        revealTimers.delete(timerKey);
      }, 15000);
      revealTimers.set(timerKey, timer);
    }
  }

  if (typeof lucide !== 'undefined') lucide.createIcons();
}

// ========================================
// Entry Form Modal (Add/Edit)
// ========================================
function openEntryFormModal(entry = null) {
  elements.entryForm.reset();
  elements.entryFormTitle.textContent = entry ? 'Edit Entry' : 'Add Entry';

  // Store entry ID for editing
  elements.entryForm.dataset.editId = entry ? entry.id : '';

  if (entry) {
    elements.entryTitle.value = entry.title;
    elements.entryCategory.value = entry.category || 'other';
    elements.entryUsername.value = entry.username || '';
    elements.entryPassword.value = entry.password || '';
    elements.entryUrl.value = entry.url || '';
    elements.entryNotes.value = entry.notes || '';
    elements.entryFavorite.checked = entry.favorite || false;
  } else {
    elements.entryFavorite.checked = false;
  }

  // Reset generator fields
  if (elements.entryGenLength) {
    elements.entryGenLength.value = 16;
    elements.entryGenLengthValue.textContent = '16';
    elements.entryGenLength.style.setProperty('--fill', '14.2857%');
  }
  if (elements.entryGenChips) {
    elements.entryGenChips.forEach(chip => {
      chip.classList.add('chip--active');
      chip.setAttribute('aria-pressed', 'true');
    });
  }
    if (elements.entryStrength) {
    if (entry && entry.password) {
      getStrength(entry.password).then(strength => {
        renderEntryFormStrengthMeter(strength, entry.password);
      });
    } else {
      elements.entryStrength.innerHTML = '<span style="color: var(--color-text-muted);">Enter a password to see strength</span>';
    }
  }


  // Clear any validation errors
  ['entry-title', 'entry-username', 'entry-password', 'entry-url'].forEach(clearFieldError);

  // Update password toggle icon - replace innerHTML since Lucide replaces <i> with <svg>
  elements.entryPasswordToggle.innerHTML = '<i data-lucide="eye" width="20" height="20"></i>';
  elements.entryPasswordToggle.setAttribute('aria-label', 'Show password');
  elements.entryPasswordToggle.setAttribute('aria-pressed', 'false');

  elements.entryFormModal.classList.add('show');
  elements.entryFormModal.hidden = false;
  elements.entryTitle.focus();

  if (typeof lucide !== 'undefined') lucide.createIcons();
}

function closeEntryFormModal() {
  elements.entryFormModal.classList.remove('show');
  setTimeout(() => {
    elements.entryFormModal.hidden = true;
    elements.entryForm.reset();
    delete elements.entryForm.dataset.editId;
    // Focus back to Add Item button
    if (elements.vaultAddBtn) elements.vaultAddBtn.focus();
  }, 200);
}

async function handleEntryFormSubmit(e) {
  e.preventDefault();

  // Double-submit guard
  if (isSavingEntry) return;
  isSavingEntry = true;

    // Get save button from modal (it lives in .modal__footer, outside <form>)
  const saveBtn = elements.entryFormModal.querySelector('button[type="submit"][form="entry-form"]');
  const originalBtnHTML = saveBtn ? saveBtn.innerHTML : 'Save Entry';
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.setAttribute('aria-busy', 'true');
    saveBtn.innerHTML = '<i data-lucide="loader" width="18" height="18" style="animation: spin 1s linear infinite;"></i> Saving...';
    if (typeof lucide !== 'undefined') lucide.createIcons();
  }


  try {
    const entryData = {
      title: elements.entryTitle.value.trim(),
      category: elements.entryCategory.value,
      username: elements.entryUsername.value.trim(),
      password: elements.entryPassword.value,
      url: elements.entryUrl.value.trim(),
      notes: elements.entryNotes.value.trim(),
      favorite: elements.entryFavorite.checked,
    };

    // Validate fields
    let hasErrors = false;

    // Title required
    if (!entryData.title) {
      showFieldError('entry-title', 'This field is required.');
      hasErrors = true;
    }

    // Password required
    if (!entryData.password) {
      showFieldError('entry-password', 'This field is required.');
      hasErrors = true;
    }

    // Username: if it contains @, validate as email
    if (entryData.username && entryData.username.includes('@')) {
      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailPattern.test(entryData.username)) {
        showFieldError('entry-username', 'Enter a valid email address, like name@example.com');
        hasErrors = true;
      }
    }

    // URL validation and normalization
    if (entryData.url) {
      try {
        const url = new URL(entryData.url);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
          showFieldError('entry-url', 'Enter a valid web address, like example.com');
          hasErrors = true;
        } else {
          // Normalize URL
          entryData.url = url.toString();
        }
      } catch {
        // If no scheme, prepend https://
        try {
          const url = new URL('https://' + entryData.url);
          if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            showFieldError('entry-url', 'Enter a valid web address, like example.com');
            hasErrors = true;
          } else {
            entryData.url = url.toString();
          }
        } catch {
          showFieldError('entry-url', 'Enter a valid web address, like example.com');
          hasErrors = true;
        }
      }
    }

    if (hasErrors) {
      // Focus first invalid field
      const firstInvalid = elements.entryForm.querySelector('[aria-invalid="true"]');
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    const isEdit = !!elements.entryForm.dataset.editId;
    let vault = getDecryptedVault();

    if (!vault) {
      showToast('Vault not unlocked', 'error');
      return;
    }

    if (isEdit) {
      // Edit existing entry
      const index = vault.entries.findIndex(e => e.id === elements.entryForm.dataset.editId);
      if (index >= 0) {
        vault.entries[index] = {
          ...vault.entries[index],
          ...entryData,
          updatedAt: Date.now()
        };
      }
    } else {
      // Add new entry
      const newEntry = createEntry(entryData);
      vault.entries.push(newEntry);
    }

    // Save vault
    const vaultPackage = await saveVault(vault);
    await storageSaveVault(vaultPackage);
    setDecryptedVault(vault);

    renderVaultList();
    updateVaultCount();
    showToast(isEdit ? 'Entry updated' : 'Entry added', 'success');
    closeEntryFormModal();
  } catch (error) {
    showToast('Failed to save: ' + error.message, 'error');
  } finally {
    // Reset button state
    isSavingEntry = false;
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.removeAttribute('aria-busy');
      saveBtn.innerHTML = originalBtnHTML;
    }
    if (typeof lucide !== 'undefined') lucide.createIcons();
  }
}

function showFieldError(fieldId, message) {
  const field = document.getElementById(fieldId);
  const errorEl = document.getElementById(fieldId + '-error');
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.classList.add('form-input--error');
  }
  if (errorEl) {
    errorEl.textContent = message;
    errorEl.style.display = 'block';
  }
}

function clearFieldError(fieldId) {
  const field = document.getElementById(fieldId);
  const errorEl = document.getElementById(fieldId + '-error');
  if (field) {
    field.removeAttribute('aria-invalid');
    field.classList.remove('form-input--error');
  }
  if (errorEl) {
    errorEl.textContent = '';
    errorEl.style.display = 'none';
  }
}

function validateUsernameField() {
  const value = elements.entryUsername.value.trim();
  if (value && value.includes('@')) {
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(value)) {
      showFieldError('entry-username', 'Enter a valid email address, like name@example.com');
      return false;
    }
  }
  clearFieldError('entry-username');
  return true;
}

function validateUrlField() {
  const value = elements.entryUrl.value.trim();
  if (value) {
    try {
      const url = new URL(value);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        showFieldError('entry-url', 'Enter a valid web address, like example.com');
        return false;
      }
    } catch {
      try {
        const url = new URL('https://' + value);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
          showFieldError('entry-url', 'Enter a valid web address, like example.com');
          return false;
        }
      } catch {
        showFieldError('entry-url', 'Enter a valid web address, like example.com');
        return false;
      }
    }
  }
  clearFieldError('entry-url');
  return true;
}

// Entry form generate password handler
async function handleEntryGeneratePassword() {
  const length = parseInt(elements.entryGenLength.value, 10);
  const charsetOptions = {};
  elements.entryGenChips.forEach(chip => {
    charsetOptions[chip.dataset.charset] = chip.classList.contains('chip--active');
  });

  // Validate at least one charset selected
  if (!Object.values(charsetOptions).some(v => v)) {
    showToast('Please select at least one character type', 'warning');
    return;
  }

  try {
    const password = generatePassword({
      length,
      upper: charsetOptions.upper,
      lower: charsetOptions.lower,
      numbers: charsetOptions.numbers,
      symbols: charsetOptions.symbols,
      excludeLookalike: false,
    });

    elements.entryPassword.value = password;
    elements.entryPassword.type = 'text';
    elements.entryPasswordToggle.innerHTML = '<i data-lucide="eye-off" width="20" height="20"></i>';
    elements.entryPasswordToggle.setAttribute('aria-label', 'Hide password');
    elements.entryPasswordToggle.setAttribute('aria-pressed', 'true');

    // Clear any password field error
    clearFieldError('entry-password');

    // Update strength meter
    const strength = await getStrength(password);
    renderEntryFormStrengthMeter(strength, password);

    // Reveal for 10 seconds then re-hide
    setTimeout(() => {
      if (elements.entryPassword.type === 'text') {
        elements.entryPassword.type = 'password';
        elements.entryPasswordToggle.innerHTML = '<i data-lucide="eye" width="20" height="20"></i>';
        elements.entryPasswordToggle.setAttribute('aria-label', 'Show password');
        elements.entryPasswordToggle.setAttribute('aria-pressed', 'false');
        if (typeof lucide !== 'undefined') lucide.createIcons();
      }
    }, 10000);

    showToast('Password generated', 'success');

    if (typeof lucide !== 'undefined') lucide.createIcons();
  } catch (error) {
    showToast('Failed to generate password: ' + error.message, 'error');
  }
}

function renderEntryFormStrengthMeter(strength, password) {
  if (!elements.entryStrength) return;

  if (!password) {
    elements.entryStrength.innerHTML = '<span style="color: var(--color-text-muted);">Enter a password to see strength</span>';
    return;
  }

  const score = strength.score;
  const labels = ['Weak', 'Fair', 'Good', 'Strong', 'Very Strong'];
  const colors = [
    'var(--color-strength-weak)',
    'var(--color-strength-fair)',
    'var(--color-strength-good)',
    'var(--color-strength-strong)',
    'var(--color-strength-strong)'
  ];

  const width = ((score + 1) / 5) * 100;
  elements.entryStrength.innerHTML = `
    <div style="display: flex; align-items: center; gap: 8px;">
      <div style="flex: 1; height: 6px; background: var(--color-bg-tertiary); border-radius: var(--radius-full); overflow: hidden;">
        <div style="width: ${width}%; height: 100%; background: ${colors[score]}; border-radius: var(--radius-full); transition: width 0.5s ease;"></div>
      </div>
      <span style="font-size: var(--font-size-sm); font-weight: 600; color: ${colors[score]}; min-width: 80px; text-align: right;">${labels[score]}</span>
    </div>
  `;
}

async function handleDeleteEntry() {
  const entry = vaultEntries.find(e => e.id === selectedEntryId);
  if (!entry) return;

  // Show in-page confirmation instead of alert/confirm
  const confirmed = await showDeleteConfirmation(entry.title);
  if (!confirmed) return;

  const vault = getDecryptedVault();
  if (!vault) return;

  vault.entries = vault.entries.filter(e => e.id !== selectedEntryId);

  try {
    const vaultPackage = await saveVault(vault);
    await storageSaveVault(vaultPackage);
    setDecryptedVault(vault);

    renderVaultList();
    updateVaultCount();
    closeEntryModal();
    showToast('Entry deleted', 'success');
  } catch (error) {
    showToast('Failed to delete: ' + error.message, 'error');
  }
}

function showDeleteConfirmation(title) {
  return new Promise((resolve) => {
    // Create a modal-like confirmation in the detail pane
    const actionsContainer = elements.vaultDetailContent.querySelector('.vault__detail-actions');
    if (!actionsContainer) {
      resolve(false);
      return;
    }

    // Store original buttons
    const originalHTML = actionsContainer.innerHTML;

    actionsContainer.innerHTML = `
      <div class="delete-confirmation" style="display: flex; flex-direction: column; gap: var(--space-3); width: 100%;">
        <p style="color: var(--color-text-secondary); margin: 0;">Delete "<strong>${escapeHtml(title)}</strong>"? This cannot be undone.</p>
        <div style="display: flex; gap: var(--space-3);">
          <button class="btn btn--secondary" id="delete-confirm-cancel" type="button">Cancel</button>
          <button class="btn btn--danger" id="delete-confirm-ok" type="button">Delete</button>
        </div>
      </div>
    `;

    const cancelBtn = document.getElementById('delete-confirm-cancel');
    const okBtn = document.getElementById('delete-confirm-ok');

    const cleanup = () => {
      actionsContainer.innerHTML = originalHTML;
      if (typeof lucide !== 'undefined') lucide.createIcons();
    };

    cancelBtn.addEventListener('click', () => {
      cleanup();
      resolve(false);
    });

    okBtn.addEventListener('click', () => {
      cleanup();
      resolve(true);
    });
  });
}

function closeEntryModal() {
  elements.entryModal.classList.remove('show');
  setTimeout(() => {
    elements.entryModal.hidden = true;
  }, 200);
}

// ========================================
// Generator Integration in Entry Form
// ========================================
// The entry form has a placeholder for generator - we'll add a "Generate" button
// that opens the generator in a modal or uses the existing generator component

// ========================================
// Utility Functions
// ========================================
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

async function copyToClipboard(text, successMessage) {
  if (!text || text === 'No username' || text === 'No URL' || text === '••••••••••••') {
    showToast('Nothing to copy', 'warning');
    return;
  }

  try {
    await navigator.clipboard.writeText(text);
    showToast(successMessage, 'success');

    // Auto-clear clipboard after 30 seconds, but only if it still holds our value
    setTimeout(async () => {
      try {
        const clipboardText = await navigator.clipboard.readText();
        if (clipboardText === text) {
          await navigator.clipboard.writeText('');
        }
      } catch (e) {
        // Ignore - clipboard API may not be available or permission denied
      }
    }, 30000);
  } catch (error) {
    showToast('Failed to copy', 'error');
  }
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function formatRelativeTime(date) {
  const now = new Date();
  const diffMs = now - date;
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSecs < 60) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

// Add spin animation for loading
const style = document.createElement('style');
style.textContent = `
  @keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
`;
document.head.appendChild(style);