/**
 * UI Module
 * Handles all DOM interactions, tab switching, theme toggling,
 * animations, and accessibility features
 */

import { checkBreach, createDebouncedBreachCheck, getKAnonymityExplanation } from './breach.js';
import { getStrength, getTips } from './strength.js';
import { generatePassword, generatePassphrase, estimateEntropy, estimatePassphraseEntropy } from './generator.js';

// State
let currentTab = 'checker';
let theme = localStorage.getItem('theme') || 'dark';
let debouncedBreachCheck = null;
let breachCheckPending = false;
let confettiInterval = null;

// DOM Elements (cached after init)
let elements = {};

/**
 * Initialize UI - cache elements, set up event listeners
 */
export function initUI() {
  cacheElements();
  applyTheme(theme);
  setupEventListeners();
  setupAccessibility();
  showTab(currentTab);
}

/**
 * Cache DOM elements for performance
 */
function cacheElements() {
  elements = {
    // Tabs
    tabButtons: document.querySelectorAll('.tab-btn'),
    tabPanels: document.querySelectorAll('.tab-panel'),

    // Theme
    themeToggle: document.getElementById('theme-toggle'),

    // Checker
    passwordInput: document.getElementById('password-input'),
    toggleVisibility: document.getElementById('toggle-visibility'),
    strengthBar: document.getElementById('strength-bar'),
    strengthLabel: document.getElementById('strength-label'),
    strengthAriaLive: document.getElementById('strength-aria-live'),
    crackTimeOnline: document.getElementById('crack-time-online'),
    crackTimeOffline: document.getElementById('crack-time-offline'),
    checklistItems: document.querySelectorAll('.checklist-item'),
    tipsContainer: document.getElementById('tips-container'),
    breachResult: document.getElementById('breach-result'),
    breachCount: document.getElementById('breach-count'),
    breachExplanation: document.getElementById('breach-explanation'),
    breachModal: document.getElementById('breach-modal'),
    breachModalClose: document.getElementById('breach-modal-close'),

    // Generator
    genMode: document.getElementById('gen-mode'),
    genPasswordOptions: document.getElementById('gen-password-options'),
    genPassphraseOptions: document.getElementById('gen-passphrase-options'),
    lengthSlider: document.getElementById('length-slider'),
    lengthValue: document.getElementById('length-value'),
    upperToggle: document.getElementById('upper-toggle'),
    lowerToggle: document.getElementById('lower-toggle'),
    numbersToggle: document.getElementById('numbers-toggle'),
    symbolsToggle: document.getElementById('symbols-toggle'),
    excludeLookalike: document.getElementById('exclude-lookalike'),
    wordCountSlider: document.getElementById('word-count-slider'),
    wordCountValue: document.getElementById('word-count-value'),
    separatorSelect: document.getElementById('separator-select'),
    capitalizeToggle: document.getElementById('capitalize-toggle'),
    addNumberToggle: document.getElementById('add-number-toggle'),
    generateBtn: document.getElementById('generate-btn'),
    generatedResult: document.getElementById('generated-result'),
    copyBtn: document.getElementById('copy-btn'),
    genStrengthBar: document.getElementById('gen-strength-bar'),
    genStrengthLabel: document.getElementById('gen-strength-label'),
    genCrackTimeOnline: document.getElementById('gen-crack-time-online'),
    genCrackTimeOffline: document.getElementById('gen-crack-time-offline'),
    toast: document.getElementById('toast'),
  };
}

/**
 * Set up all event listeners
 */
function setupEventListeners() {
  // Tab switching
  elements.tabButtons.forEach(btn => {
    btn.addEventListener('click', () => showTab(btn.dataset.tab));
  });

  // Theme toggle
  elements.themeToggle.addEventListener('click', toggleTheme);

  // Checker - password input
  elements.passwordInput.addEventListener('input', handlePasswordInput);
  elements.toggleVisibility.addEventListener('click', togglePasswordVisibility);

  // Checker - breach modal
  elements.breachExplanation.addEventListener('click', showBreachExplanation);
  elements.breachModalClose.addEventListener('click', hideBreachExplanation);
  elements.breachModal.addEventListener('click', (e) => {
    if (e.target === elements.breachModal) hideBreachExplanation();
  });

  // Generator - mode switch
  elements.genMode.addEventListener('change', handleModeChange);

  // Generator - password options
  elements.lengthSlider.addEventListener('input', (e) => {
    elements.lengthValue.textContent = e.target.value;
  });

  // Generator - passphrase options
  elements.wordCountSlider.addEventListener('input', (e) => {
    elements.wordCountValue.textContent = e.target.value;
  });

  // Generator - generate button
  elements.generateBtn.addEventListener('click', handleGenerate);

  // Generator - copy button
  elements.copyBtn.addEventListener('click', handleCopy);

  // Keyboard accessibility
  document.addEventListener('keydown', handleKeydown);
}

/**
 * Set up accessibility features
 */
function setupAccessibility() {
  // ARIA live region for strength announcements
  if (elements.strengthAriaLive) {
    elements.strengthAriaLive.setAttribute('aria-live', 'polite');
    elements.strengthAriaLive.setAttribute('aria-atomic', 'true');
  }

  // Ensure all interactive elements have proper labels
  elements.toggleVisibility.setAttribute('aria-label', 'Show password');
  elements.toggleVisibility.setAttribute('aria-pressed', 'false');
}

/**
 * Show tab panel
 * @param {string} tabName - 'checker' or 'generator'
 */
function showTab(tabName) {
  currentTab = tabName;

  elements.tabButtons.forEach(btn => {
    const isActive = btn.dataset.tab === tabName;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', isActive);
  });

  elements.tabPanels.forEach(panel => {
    const isActive = panel.id === `${tabName}-panel`;
    panel.classList.toggle('active', isActive);
    panel.hidden = !isActive;
  });

  // Initialize debounced breach check when showing checker tab
  if (tabName === 'checker' && !debouncedBreachCheck) {
    debouncedBreachCheck = createDebouncedBreachCheck();
  }
}

/**
 * Toggle dark/light theme
 */
function toggleTheme() {
  theme = theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('theme', theme);
  applyTheme(theme);
}

/**
 * Apply theme to document
 * @param {string} themeName - 'dark' or 'light'
 */
function applyTheme(themeName) {
  document.documentElement.setAttribute('data-theme', themeName);
  elements.themeToggle.textContent = themeName === 'dark' ? '☀️' : '🌙';
  elements.themeToggle.setAttribute('aria-label', `Switch to ${themeName === 'dark' ? 'light' : 'dark'} mode`);
}

/**
 * Handle password input in checker
 * @param {Event} e - Input event
 */
async function handlePasswordInput(e) {
  const password = e.target.value;

  // Update strength immediately
  const strength = await getStrength(password);
  updateStrengthUI(strength);
  updateChecklistUI(strength.checklist);

  // Update breach check (debounced)
  if (debouncedBreachCheck) {
    breachCheckPending = true;
    debouncedBreachCheck(password, handleBreachResult);
  }
}

/**
 * Update strength UI elements
 * @param {Object} strength - Strength analysis result
 */
function updateStrengthUI(strength) {
  // Animate strength bar
  const width = ((strength.score + 1) / 5) * 100; // 20%, 40%, 60%, 80%, 100%
  elements.strengthBar.style.width = `${width}%`;
  elements.strengthBar.className = 'strength-bar'; // Reset classes
  elements.strengthBar.classList.add(getStrengthClass(strength.score, strength.common));

  // Update label
  const label = strength.common ? 'Common password - easily hacked!' : strength.label;
  elements.strengthLabel.textContent = label;
  elements.strengthLabel.className = 'strength-label';
  elements.strengthLabel.classList.add(getStrengthClass(strength.score, strength.common));

  // Update ARIA live region
  elements.strengthAriaLive.textContent = `Password strength: ${label}`;

  // Update crack times
  elements.crackTimeOnline.textContent = strength.crackTimes.online;
  elements.crackTimeOffline.textContent = strength.crackTimes.offline;

  // Update tips
  updateTipsUI(strength.feedback);

  // Confetti on strong
  if (strength.score >= 3 && !strength.common) {
    triggerConfetti();
  }
}

/**
 * Get CSS class for strength level
 * @param {number} score - 0-4
 * @param {boolean} common - Is common password
 * @returns {string} CSS class
 */
function getStrengthClass(score, common) {
  if (common || score === 0) return 'weak';
  if (score === 1) return 'weak';
  if (score === 2) return 'fair';
  if (score === 3) return 'good';
  return 'strong';
}

/**
 * Update checklist UI
 * @param {Object} checklist - Checklist items
 */
function updateChecklistUI(checklist) {
  const items = {
    length: elements.checklistItems[0],
    notCommon: elements.checklistItems[1],
    noRepeats: elements.checklistItems[2],
    noKeyboardPatterns: elements.checklistItems[3],
    notBreached: elements.checklistItems[4],
  };

  Object.entries(checklist).forEach(([key, passed]) => {
    const item = items[key];
    if (!item) return;

    const icon = item.querySelector('.checklist-icon');
    item.classList.toggle('passed', passed === true);
    item.classList.toggle('failed', passed === false);
    item.classList.toggle('pending', passed === null);

    if (icon) {
      if (passed === true) icon.textContent = '✓';
      else if (passed === false) icon.textContent = '✗';
      else icon.textContent = '⟳';
    }
  });
}

/**
 * Update tips UI
 * @param {Object} feedback - zxcvbn feedback
 */
function updateTipsUI(feedback) {
  const tips = getTips(feedback);
  elements.tipsContainer.innerHTML = '';

  if (tips.length === 0) {
    elements.tipsContainer.innerHTML = '<p class="no-tips">Great! No obvious improvements needed.</p>';
    return;
  }

  const ul = document.createElement('ul');
  tips.forEach(tip => {
    const li = document.createElement('li');
    li.textContent = tip;
    ul.appendChild(li);
  });
  elements.tipsContainer.appendChild(ul);
}

/**
 * Handle breach check result
 * @param {Object} result - Breach check result
 */
function handleBreachResult(result) {
  breachCheckPending = false;

  // Update checklist
  const breachItem = elements.checklistItems[4];
  if (breachItem) {
    breachItem.classList.toggle('passed', !result.breached && !result.error);
    breachItem.classList.toggle('failed', result.breached);
    breachItem.classList.toggle('pending', false);
    const icon = breachItem.querySelector('.checklist-icon');
    if (icon) {
      icon.textContent = result.breached ? '✗' : (result.error ? '!' : '✓');
    }
  }

  // Update breach result display
  if (result.error) {
    elements.breachResult.textContent = 'Check unavailable';
    elements.breachResult.className = 'breach-result error';
    elements.breachCount.textContent = '';
  } else if (result.breached) {
    elements.breachResult.textContent = 'Found in known breaches';
    elements.breachResult.className = 'breach-result breached';
    elements.breachCount.textContent = `${result.count.toLocaleString()} known occurrences`;
  } else {
    elements.breachResult.textContent = 'Not found in known breaches';
    elements.breachResult.className = 'breach-result safe';
    elements.breachCount.textContent = '';
  }
}

/**
 * Toggle password visibility
 */
function togglePasswordVisibility() {
  const isPassword = elements.passwordInput.type === 'password';
  elements.passwordInput.type = isPassword ? 'text' : 'password';
  elements.toggleVisibility.textContent = isPassword ? '🙈' : '👁️';
  elements.toggleVisibility.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
  elements.toggleVisibility.setAttribute('aria-pressed', isPassword);
}

/**
 * Show breach explanation modal
 */
function showBreachExplanation() {
  elements.breachModal.querySelector('.modal-content').innerHTML = getKAnonymityExplanation();
  elements.breachModal.classList.add('show');
  elements.breachModal.hidden = false;
  elements.breachModalClose.focus();
}

/**
 * Hide breach explanation modal
 */
function hideBreachExplanation() {
  elements.breachModal.classList.remove('show');
  setTimeout(() => {
    elements.breachModal.hidden = true;
  }, 200);
}

/**
 * Handle generator mode change
 * @param {Event} e - Change event
 */
function handleModeChange(e) {
  const isPassword = e.target.value === 'password';
  elements.genPasswordOptions.hidden = !isPassword;
  elements.genPassphraseOptions.hidden = isPassword;
}

/**
 * Handle generate button click
 */
async function handleGenerate() {
  const mode = elements.genMode.value;

  let result;
  let entropy;

  if (mode === 'password') {
    const options = {
      length: parseInt(elements.lengthSlider.value, 10),
      upper: elements.upperToggle.checked,
      lower: elements.lowerToggle.checked,
      numbers: elements.numbersToggle.checked,
      symbols: elements.symbolsToggle.checked,
      excludeLookalike: elements.excludeLookalike.checked,
    };

    // Validate at least one option selected
    if (!options.upper && !options.lower && !options.numbers && !options.symbols) {
      showToast('Please select at least one character type');
      return;
    }

    result = generatePassword(options);
    entropy = estimateEntropy(result, options);
  } else {
    const options = {
      wordCount: parseInt(elements.wordCountSlider.value, 10),
      separator: elements.separatorSelect.value,
      capitalize: elements.capitalizeToggle.checked,
      addNumber: elements.addNumberToggle.checked,
    };

    result = generatePassphrase(options);
    entropy = estimatePassphraseEntropy(result, options);
  }

  // Display result
  elements.generatedResult.value = result;
  elements.copyBtn.disabled = false;

  // Get strength for generated result
  const strength = await getStrength(result);
  updateGeneratedStrengthUI(strength, entropy);
}

/**
 * Update generated password strength UI
 * @param {Object} strength - Strength analysis
 * @param {number} entropy - Entropy in bits
 */
function updateGeneratedStrengthUI(strength, entropy) {
  const width = ((strength.score + 1) / 5) * 100;
  elements.genStrengthBar.style.width = `${width}%`;
  elements.genStrengthBar.className = 'strength-bar';
  elements.genStrengthBar.classList.add(getStrengthClass(strength.score, strength.common));

  const label = strength.common ? 'Common password - easily hacked!' : strength.label;
  elements.genStrengthLabel.textContent = `${label} (${entropy.toFixed(1)} bits entropy)`;
  elements.genStrengthLabel.className = 'strength-label';
  elements.genStrengthLabel.classList.add(getStrengthClass(strength.score, strength.common));

  elements.genCrackTimeOnline.textContent = strength.crackTimes.online;
  elements.genCrackTimeOffline.textContent = strength.crackTimes.offline;
}

/**
 * Handle copy button click
 */
async function handleCopy() {
  const result = elements.generatedResult.value;
  if (!result) return;

  try {
    await navigator.clipboard.writeText(result);
    showToast('Copied!');

    // Auto-clear clipboard after 30 seconds
    setTimeout(async () => {
      try {
        await navigator.clipboard.writeText('');
      } catch (e) {
        // Ignore clipboard clear errors
      }
    }, 30000);
  } catch (error) {
    showToast('Failed to copy');
  }
}

/**
 * Show toast notification
 * @param {string} message - Toast message
 */
function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add('show');

  setTimeout(() => {
    elements.toast.classList.remove('show');
  }, 2000);
}

/**
 * Trigger confetti effect
 */
function triggerConfetti() {
  if (confettiInterval) return; // Prevent multiple

  const colors = ['#ff6b6b', '#4ecdc4', '#ffe66d', '#a8e6cf', '#ff8b94'];
  const confettiContainer = document.getElementById('confetti-container');
  if (!confettiContainer) return;

  confettiInterval = setInterval(() => {
    const confetti = document.createElement('div');
    confetti.className = 'confetti';
    confetti.style.left = `${Math.random() * 100}%`;
    confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
    confetti.style.animationDuration = `${2 + Math.random() * 2}s`;
    confettiContainer.appendChild(confetti);

    // Clean up after animation
    setTimeout(() => confetti.remove(), 4000);
  }, 50);

  // Stop after 1 second
  setTimeout(() => {
    clearInterval(confettiInterval);
    confettiInterval = null;
  }, 1000);
}

/**
 * Handle keyboard shortcuts
 * @param {KeyboardEvent} e - Keydown event
 */
function handleKeydown(e) {
  // Escape to close modal
  if (e.key === 'Escape' && !elements.breachModal.hidden) {
    hideBreachExplanation();
  }

  // Ctrl/Cmd + Enter to generate
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && currentTab === 'generator') {
    handleGenerate();
  }

  // Tab navigation with arrow keys
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const activeTab = document.querySelector('.tab-btn.active');
    const tabs = Array.from(elements.tabButtons);
    const currentIndex = tabs.indexOf(activeTab);

    if (currentIndex !== -1) {
      let newIndex;
      if (e.key === 'ArrowLeft') {
        newIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      } else {
        newIndex = (currentIndex + 1) % tabs.length;
      }
      tabs[newIndex].click();
      tabs[newIndex].focus();
      e.preventDefault();
    }
  }
}