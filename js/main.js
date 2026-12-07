/**
 * Main Entry Point - Password Manager App Shell
 * Initializes the application
 */

import { initUI, mountGenerator, mountChecker } from './ui.js';
import { initVaultUI } from './vaultUI.js';

/**
 * Initialize the application when DOM is ready
 */
document.addEventListener('DOMContentLoaded', () => {
  // Initialize UI
  initUI();

  // Initialize Vault UI (handles lock screen, vault operations)
  initVaultUI();

  // Make mount functions globally available for potential future use
  window.PasswordManager = {
    mountGenerator,
    mountChecker,
  };

  // Log initialization (no sensitive data)
  console.log('Password Manager initialized');
});

/**
 * Handle unhandled promise rejections
 * Prevents silent failures
 */
window.addEventListener('unhandledrejection', (event) => {
  console.error('Unhandled promise rejection:', event.reason);
  // Don't expose error details to user in production
});