/**
 * Main Entry Point - Password Manager App Shell
 * Initializes the application
 */

import { initUI, mountGenerator, mountChecker, showToast } from './ui.js';
import { initVaultUI } from './vaultUI.js';
import { initHealth } from './health.js';

/**
 * Initialize the application when DOM is ready
 * Also handles case where DOMContentLoaded already fired (module timing)
 */
function initializeApp() {
  // Initialize UI
  initUI();

  // Initialize Vault UI (handles lock screen, vault operations)
  initVaultUI();

  // Initialize Health page
  initHealth();

  // Make mount functions globally available for potential future use
  window.PasswordManager = {
    mountGenerator,
    mountChecker,
  };

  // Log initialization (no sensitive data)
  console.log('Password Manager initialized');
}

// Run immediately if DOM is already ready, otherwise wait for DOMContentLoaded
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeApp);
} else {
  initializeApp();
}

/**
 * Handle unhandled promise rejections
 * Prevents silent failures
 */
window.addEventListener('unhandledrejection', (event) => {
  console.error('Unhandled promise rejection:', event.reason);
  // Don't expose error details to user in production
});