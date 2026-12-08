/**
 * Health Page Module - Password vault security analysis
 * Analyzes decrypted vault entries for weak, reused, breached, and old passwords
 */

import { getStrength } from './strength.js';
import { checkBreach } from './breach.js';
import { showToast } from './ui.js';
import { getDecryptedVault, isUnlocked } from './vault.js';

// ========================================
// State
// ========================================
let healthElements = {};
let healthData = {
  weak: [],
  reused: [],
  breached: [],
  old: [],
  total: 0,
  score: 0,
};
let breachCheckInProgress = false;
let breachCheckAborted = false;

// ========================================
// Initialization
// ========================================
export async function initHealth() {
  cacheElements();
  setupEventListeners();

  // Listen for vault unlock/lock events
  window.addEventListener('vault-unlocked', () => {
    refreshHealth();
  });

  window.addEventListener('vault-locked', () => {
    clearHealth();
  });

  // Initial render if vault is already unlocked
  if (isUnlocked()) {
    await refreshHealth();
  }
}

function cacheElements() {
  healthElements = {
    // Stat cards
    weakCount: document.getElementById('health-weak'),
    fairCount: document.getElementById('health-fair'),
    goodCount: document.getElementById('health-good'),
    totalCount: document.getElementById('health-total'),

    // Recommendations list
    recommendationsList: document.getElementById('health-recommendations'),

    // Breach check button (to be added dynamically)
    breachCheckBtn: null,
    breachProgress: null,
    breachProgressBar: null,
    breachProgressText: null,
  };
}

function setupEventListeners() {
  // We'll add the breach check button dynamically in renderHealth()
}

// ========================================
// Main Health Analysis
// ========================================
export async function refreshHealth() {
  const vault = getDecryptedVault();
  if (!vault || !vault.entries) {
    renderEmptyState();
    return;
  }

  const entries = vault.entries;
  healthData.total = entries.length;

  // Run all analyses
  await analyzeWeakPasswords(entries);
  analyzeReusedPasswords(entries);
  analyzeOldPasswords(entries);

  // Breach check is manual - don't run automatically
  healthData.breached = [];

  // Calculate overall score
  calculateSecurityScore();

  // Render everything
  renderHealth();
}

function renderEmptyState() {
  healthData = { weak: [], reused: [], breached: [], old: [], total: 0, score: 100 };

  healthElements.weakCount.textContent = '0';
  healthElements.fairCount.textContent = '0';
  healthElements.goodCount.textContent = '0';
  healthElements.totalCount.textContent = '0';

  healthElements.recommendationsList.innerHTML = `
    <li class="health__recommendation health__recommendation--empty">
      <div class="health__recommendation-icon" aria-hidden="true">
        <i data-lucide="database" width="14" height="14"></i>
      </div>
      <div class="health__recommendation-content">
        <div class="health__recommendation-title">No entries in vault</div>
        <div class="health__recommendation-description">Add some passwords to see security analysis.</div>
      </div>
    </li>
  `;

  updateScoreRing(100);

  if (typeof lucide !== 'undefined') lucide.createIcons();
}

function clearHealth() {
  healthData = { weak: [], reused: [], breached: [], old: [], total: 0, score: 0 };
  healthElements.weakCount.textContent = '0';
  healthElements.fairCount.textContent = '0';
  healthElements.goodCount.textContent = '0';
  healthElements.totalCount.textContent = '0';
  healthElements.recommendationsList.innerHTML = '';
  updateScoreRing(0);
}

// ========================================
// Analysis Functions
// ========================================
async function analyzeWeakPasswords(entries) {
  healthData.weak = [];

  for (const entry of entries) {
    if (!entry.password) continue;

    const strength = await getStrength(entry.password);
    if (strength.score < 3) { // Weak or Fair (0, 1, 2)
      healthData.weak.push({
        entry,
        strength,
        score: strength.score,
      });
    }
  }

  // Sort by score (weakest first)
  healthData.weak.sort((a, b) => a.score - b.score);
}

function analyzeReusedPasswords(entries) {
  const passwordGroups = new Map();

  for (const entry of entries) {
    if (!entry.password) continue;
    const key = entry.password;
    if (!passwordGroups.has(key)) {
      passwordGroups.set(key, []);
    }
    passwordGroups.get(key).push(entry);
  }

  healthData.reused = [];
  for (const [password, group] of passwordGroups) {
    if (group.length > 1) {
      healthData.reused.push({
        entries: group,
        count: group.length,
        // Don't store the password itself
      });
    }
  }

  // Sort by count (most reused first)
  healthData.reused.sort((a, b) => b.count - a.count);
}

function analyzeOldPasswords(entries) {
  const now = Date.now();
  const DAYS_180 = 180 * 24 * 60 * 60 * 1000;

  healthData.old = entries
    .filter(entry => entry.updatedAt && (now - entry.updatedAt > DAYS_180))
    .sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0)); // Oldest first
}

function calculateSecurityScore() {
  if (healthData.total === 0) {
    healthData.score = 100;
    return;
  }

  // Weighted scoring
  // Weak passwords: -15 points each (max -50)
  // Reused passwords: -10 points per group (max -30)
  // Breached passwords: -20 points each (max -40)
  // Old passwords: -5 points each (max -20)

  const weakPenalty = Math.min(healthData.weak.length * 15, 50);
  const reusedPenalty = Math.min(healthData.reused.length * 10, 30);
  const breachedPenalty = Math.min(healthData.breached.length * 20, 40);
  const oldPenalty = Math.min(healthData.old.length * 5, 20);

  healthData.score = Math.max(0, 100 - weakPenalty - reusedPenalty - breachedPenalty - oldPenalty);
}

// ========================================
// Breach Check
// ========================================
export async function runBreachCheck() {
  if (breachCheckInProgress) return;

  const vault = getDecryptedVault();
  if (!vault || !vault.entries || vault.entries.length === 0) {
    showToast('No entries to check', 'info');
    return;
  }

  const entriesWithPasswords = vault.entries.filter(e => e.password);
  if (entriesWithPasswords.length === 0) {
    showToast('No passwords to check', 'info');
    return;
  }

  breachCheckInProgress = true;
  breachCheckAborted = false;
  healthData.breached = [];

  showBreachProgress(true);
  updateBreachProgress(0, entriesWithPasswords.length, 'Starting...');

  try {
    for (let i = 0; i < entriesWithPasswords.length; i++) {
      if (breachCheckAborted) break;

      const entry = entriesWithPasswords[i];
      updateBreachProgress(i, entriesWithPasswords.length, `Checking "${escapeHtml(entry.title)}"...`);

      const result = await checkBreach(entry.password);

      if (result.breached) {
        healthData.breached.push({
          entry,
          count: result.count,
        });
      }

      // Short delay between requests to be nice to the API
      if (i < entriesWithPasswords.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 300));
      }
    }

    if (!breachCheckAborted) {
      updateBreachProgress(entriesWithPasswords.length, entriesWithPasswords.length, 'Complete!');
      await new Promise(resolve => setTimeout(resolve, 1000));
      showToast(`Breach check complete. ${healthData.breached.length} compromised password(s) found.`,
        healthData.breached.length > 0 ? 'warning' : 'success');
    }
  } catch (error) {
    showToast('Breach check failed: ' + error.message, 'error');
  } finally {
    breachCheckInProgress = false;
    showBreachProgress(false);
    calculateSecurityScore();
    renderHealth();
  }
}

export function abortBreachCheck() {
  breachCheckAborted = true;
}

// ========================================
// Rendering
// ========================================
function renderHealth() {
  // Update stat cards
  healthElements.weakCount.textContent = healthData.weak.length;
  healthElements.fairCount.textContent = healthData.reused.length;

  // Calculate strong passwords: entries with NO issues (not weak, not reused, not breached, not old)
  const entriesWithIssues = new Set();
  healthData.weak.forEach(w => entriesWithIssues.add(w.entry.id));
  healthData.reused.forEach(g => g.entries.forEach(e => entriesWithIssues.add(e.id)));
  healthData.breached.forEach(b => entriesWithIssues.add(b.entry.id));
  healthData.old.forEach(e => entriesWithIssues.add(e.id));
  const strongCount = Math.max(0, healthData.total - entriesWithIssues.size);

  healthElements.goodCount.textContent = strongCount;
  healthElements.totalCount.textContent = healthData.total;

  // Update score ring
  updateScoreRing(healthData.score);

  // Build recommendations list
  renderRecommendations();

  if (typeof lucide !== 'undefined') lucide.createIcons();
}

function updateScoreRing(score) {
  // Find or create the score ring
  let scoreRing = document.getElementById('health-score-ring');
  let scoreValue = document.getElementById('health-score-value');

  if (!scoreRing) {
    // Create score ring if it doesn't exist - add it before recommendations
    const recommendationsSection = healthElements.recommendationsList.closest('.health__recommendations');
    if (recommendationsSection) {
      const scoreHtml = `
        <div class="health__score" style="margin-bottom: var(--space-6);">
          <div class="health__score-ring" id="health-score-ring" role="img" aria-label="Security score ${score} out of 100">
            <svg width="120" height="120" viewBox="0 0 120 120" style="transform: rotate(-90deg);">
              <circle cx="60" cy="60" r="50" fill="none" stroke="var(--color-border-primary)" stroke-width="8"/>
              <circle id="health-score-circle" cx="60" cy="60" r="50" fill="none" stroke="var(--color-accent)" stroke-width="8" stroke-linecap="round" stroke-dasharray="314" stroke-dashoffset="314" style="transition: stroke-dashoffset 0.8s ease, stroke-color 0.3s ease;"/>
            </svg>
            <div class="health__score-value" id="health-score-value">${score}</div>
            <div class="health__score-label">Security Score</div>
          </div>
          <div class="health__score-breakdown" id="health-score-breakdown"></div>
        </div>
      `;
      recommendationsSection.insertAdjacentHTML('beforebegin', scoreHtml);
      scoreRing = document.getElementById('health-score-ring');
      scoreValue = document.getElementById('health-score-value');
    }
  }

  if (scoreRing && scoreValue) {
    const circumference = 314; // 2 * PI * 50
    const offset = circumference - (score / 100) * circumference;

    // Determine color based on score
    let strokeColor = 'var(--color-success)';
    if (score < 40) strokeColor = 'var(--color-danger)';
    else if (score < 70) strokeColor = 'var(--color-warning)';

    const circle = document.getElementById('health-score-circle');
    if (circle) {
      circle.style.stroke = strokeColor;
      circle.style.strokeDashoffset = offset;
    }
    scoreValue.textContent = score;
  }

  // Update breakdown
  renderScoreBreakdown();
}

function renderScoreBreakdown() {
  const breakdown = document.getElementById('health-score-breakdown');
  if (!breakdown) return;

  const items = [
    { label: 'Weak passwords', count: healthData.weak.length, color: 'var(--color-danger)', icon: 'alert-triangle' },
    { label: 'Reused passwords', count: healthData.reused.length, color: 'var(--color-warning)', icon: 'alert-circle' },
    { label: 'Breached passwords', count: healthData.breached.length, color: 'var(--color-danger)', icon: 'shield' },
    { label: 'Old passwords', count: healthData.old.length, color: 'var(--color-text-muted)', icon: 'rotate-ccw' },
  ];

  breakdown.innerHTML = `
    <div style="display: flex; flex-wrap: wrap; gap: var(--space-3); margin-top: var(--space-4);">
      ${items.map(item => `
        <div class="health__score-item" style="display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-3); background: var(--color-bg-secondary); border: 1px solid var(--color-border-primary); border-radius: var(--radius-md); font-size: var(--font-size-sm);">
          <i data-lucide="${item.icon}" width="14" height="14" style="color: ${item.color};"></i>
          <span style="color: var(--color-text-secondary);">${item.label}</span>
          <span style="color: ${item.color}; font-weight: 600; margin-left: auto;">${item.count}</span>
        </div>
      `).join('')}
    </div>
  `;

  if (typeof lucide !== 'undefined') lucide.createIcons();
}

function renderRecommendations() {
  const list = healthElements.recommendationsList;
  const recommendations = [];

  // Weak passwords
  if (healthData.weak.length > 0) {
    recommendations.push({
      icon: 'alert-triangle',
      title: `${healthData.weak.length} weak password${healthData.weak.length !== 1 ? 's' : ''} found`,
      description: 'These passwords are vulnerable to cracking. Consider replacing them with stronger ones.',
      type: 'weak',
      entries: healthData.weak.map(w => w.entry),
    });
  }

  // Reused passwords
  if (healthData.reused.length > 0) {
    const totalReused = healthData.reused.reduce((sum, g) => sum + g.count, 0);
    recommendations.push({
      icon: 'alert-circle',
      title: `${healthData.reused.length} reused password${healthData.reused.length !== 1 ? 's' : ''} (${totalReused} entries)`,
      description: 'Using the same password across multiple accounts puts all of them at risk if one is compromised.',
      type: 'reused',
      entries: healthData.reused.flatMap(g => g.entries),
    });
  }

  // Breached passwords
  if (healthData.breached.length > 0) {
    recommendations.push({
      icon: 'shield',
      title: `${healthData.breached.length} breached password${healthData.breached.length !== 1 ? 's' : ''} found`,
      description: 'These passwords have appeared in known data breaches. Change them immediately.',
      type: 'breached',
      entries: healthData.breached.map(b => b.entry),
    });
  }

  // Old passwords
  if (healthData.old.length > 0) {
    recommendations.push({
      icon: 'rotate-ccw',
      title: `${healthData.old.length} password${healthData.old.length !== 1 ? 's' : ''} older than 180 days`,
      description: 'Regularly rotating passwords reduces the window of exposure if a breach occurs.',
      type: 'old',
      entries: healthData.old,
    });
  }

  // If no issues, show positive message
  if (recommendations.length === 0 && healthData.total > 0) {
    list.innerHTML = `
      <li class="health__recommendation health__recommendation--good">
        <div class="health__recommendation-icon" aria-hidden="true">
          <i data-lucide="check-circle-2" width="14" height="14" style="color: var(--color-success);"></i>
        </div>
        <div class="health__recommendation-content">
          <div class="health__recommendation-title">All clear!</div>
          <div class="health__recommendation-description">Your vault looks healthy. No weak, reused, breached, or old passwords detected.</div>
        </div>
      </li>
    `;
    return;
  }

  // If vault is empty, show empty state
  if (healthData.total === 0) {
    renderEmptyState();
    return;
  }

  // Render recommendations with fix buttons
  list.innerHTML = recommendations.map(rec => `
    <li class="health__recommendation health__recommendation--${rec.type}" data-type="${rec.type}">
      <div class="health__recommendation-icon" aria-hidden="true">
        <i data-lucide="${rec.icon}" width="14" height="14"></i>
      </div>
      <div class="health__recommendation-content">
        <div class="health__recommendation-title">${rec.title}</div>
        <div class="health__recommendation-description">${rec.description}</div>
        <div class="health__recommendation-entries" style="margin-top: var(--space-3); display: flex; flex-wrap: wrap; gap: var(--space-2);">
          ${rec.entries.slice(0, 5).map(entry => `
            <button class="health__fix-btn" data-entry-id="${entry.id}" type="button" style="display: inline-flex; align-items: center; gap: var(--space-1); padding: var(--space-1) var(--space-2); background: var(--color-bg-secondary); border: 1px solid var(--color-border-primary); border-radius: var(--radius-sm); font-size: var(--font-size-xs); color: var(--color-text-secondary); cursor: pointer; transition: all var(--transition-fast);">
              <i data-lucide="edit" width="12" height="12"></i>
              Fix
            </button>
          `).join('')}
          ${rec.entries.length > 5 ? `<span style="color: var(--color-text-muted); font-size: var(--font-size-xs); align-self: center;">+${rec.entries.length - 5} more</span>` : ''}
        </div>
      </div>
    </li>
  `).join('');

  // Add breach check button at the end
  const breachBtnHtml = `
    <li class="health__recommendation health__recommendation--breach-check" style="border-top: 1px solid var(--color-border-primary); padding-top: var(--space-4); margin-top: var(--space-4);">
      <div class="health__recommendation-icon" aria-hidden="true">
        <i data-lucide="shield-check" width="14" height="14"></i>
      </div>
      <div class="health__recommendation-content" style="flex: 1;">
        <div class="health__recommendation-title">Breach Monitoring</div>
        <div class="health__recommendation-description">Check your passwords against known data breaches using k-anonymity (only first 5 chars of hash sent).</div>
        <div id="health-breach-progress" style="display: none; margin-top: var(--space-3);">
          <div style="display: flex; align-items: center; gap: var(--space-3);">
            <div style="flex: 1; height: 6px; background: var(--color-bg-tertiary); border-radius: var(--radius-full); overflow: hidden;">
              <div id="health-breach-progress-bar" style="width: 0%; height: 100%; background: var(--color-accent); border-radius: var(--radius-full); transition: width 0.3s ease;"></div>
            </div>
            <span id="health-breach-progress-text" style="font-size: var(--font-size-sm); color: var(--color-text-secondary); min-width: 180px;">Starting...</span>
          </div>
        </div>
      </div>
      <div style="display: flex; gap: var(--space-2); align-items: center;">
        <button id="health-breach-check-btn" class="btn btn--primary" type="button" style="white-space: nowrap;">
          <i data-lucide="refresh-cw" width="16" height="16"></i>
          <span>Run Breach Check</span>
        </button>
        <button id="health-breach-abort-btn" class="btn btn--ghost btn--sm" type="button" style="display: none; white-space: nowrap;">
          <i data-lucide="x" width="14" height="14"></i>
          Abort
        </button>
      </div>
    </li>
  `;

  list.insertAdjacentHTML('beforeend', breachBtnHtml);

  // Add event listeners for fix buttons
  list.querySelectorAll('.health__fix-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const entryId = btn.dataset.entryId;
      openEntryInVault(entryId);
    });
  });

  // Add event listeners for breach check buttons
  const breachCheckBtn = document.getElementById('health-breach-check-btn');
  const breachAbortBtn = document.getElementById('health-breach-abort-btn');

  if (breachCheckBtn) {
    breachCheckBtn.addEventListener('click', async () => {
      breachCheckBtn.style.display = 'none';
      breachAbortBtn.style.display = 'inline-flex';
      document.getElementById('health-breach-progress').style.display = 'block';
      await runBreachCheck();
      breachCheckBtn.style.display = 'inline-flex';
      breachAbortBtn.style.display = 'none';
    });
  }

  if (breachAbortBtn) {
    breachAbortBtn.addEventListener('click', () => {
      abortBreachCheck();
      breachAbortBtn.style.display = 'none';
      breachCheckBtn.style.display = 'inline-flex';
    });
  }

  if (typeof lucide !== 'undefined') lucide.createIcons();
}

function showBreachProgress(show) {
  const progress = document.getElementById('health-breach-progress');
  if (progress) {
    progress.style.display = show ? 'block' : 'none';
  }
}

function updateBreachProgress(current, total, text) {
  const bar = document.getElementById('health-breach-progress-bar');
  const progressText = document.getElementById('health-breach-progress-text');

  if (bar) {
    const percent = total > 0 ? (current / total) * 100 : 0;
    bar.style.width = `${percent}%`;
  }

  if (progressText) {
    progressText.textContent = text;
  }
}

function openEntryInVault(entryId) {
  // Navigate to vault page and select the entry
  window.dispatchEvent(new CustomEvent('navigate-page', { detail: { pageName: 'vault' } }));
  window.dispatchEvent(new CustomEvent('health-fix-entry', { detail: { entryId } }));
}

// ========================================
// Utility
// ========================================
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}