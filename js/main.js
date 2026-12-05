/**
 * Main Entry Point
 * Initializes the Password Toolkit application
 */

import { initUI } from './ui.js';

/**
 * Initialize the application when DOM is ready
 */
document.addEventListener('DOMContentLoaded', () => {
  // Initialize UI
  initUI();

  // Log initialization (no sensitive data)
  console.log('Password Toolkit initialized');
});

/**
 * Handle unhandled promise rejections
 * Prevents silent failures
 */
window.addEventListener('unhandledrejection', (event) => {
  console.error('Unhandled promise rejection:', event.reason);
  // Don't expose error details to user in production
});