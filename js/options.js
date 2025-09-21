/**
 * IssueAlert Options Script
 * Handles advanced settings page functionality
 */

class IssueAlertOptions {
  constructor() {
    this.settings = {};
    this.stats = {};
    this.defaultKeywords = [
      "I'll take this",
      "working on it", 
      "assigned myself",
      "taking this",
      "I'll fix this"
    ];
    this.init();
  }

  async init() {
    console.log('IssueAlert options page initializing');
    
    // Load current settings and stats
    await this.loadSettings();
    await this.loadStats();
    
    // Setup UI
    this.setupUI();
    this.setupEventListeners();
    
    // Update display
    this.updateUI();
  }

  /**
   * Load settings from background script
   */
  async loadSettings() {
    try {
      const response = await this.sendMessage({ type: 'GET_SETTINGS' });
      if (response.success) {
        this.settings = response.data;
      }
    } catch (error) {
      console.error('Failed to load settings:', error);
    }
  }

  /**
   * Load stats from background script
   */
  async loadStats() {
    try {
      const response = await this.sendMessage({ type: 'GET_STATS' });
      if (response.success) {
        this.stats = response.data;
      }
    } catch (error) {
      console.error('Failed to load stats:', error);
    }
  }

  /**
   * Setup UI elements with current values
   */
  setupUI() {
    // Detection settings
    document.getElementById('sensitivity-select').value = this.settings.sensitivity || 'balanced';
    document.getElementById('stale-threshold').value = this.settings.staleThreshold || 30;
  document.getElementById('ignore-maintainers').checked = this.settings.ignoreMaintainers || false;
  document.getElementById('github-token').value = this.settings.githubToken || '';
  document.getElementById('use-local-nlp').checked = this.settings.useLocalNLP || false;

    // Custom keywords
    this.renderKeywords();

    // Display settings
    document.getElementById('show-confidence').checked = this.settings.showConfidenceScore !== false;
    document.getElementById('enable-tooltips').checked = this.settings.enableTooltips !== false;
    document.getElementById('indicator-position').value = this.settings.indicatorPosition || 'right';
  document.getElementById('show-inline-why').checked = this.settings.showInlineWhyByDefault !== false;
  document.getElementById('inline-why-on-hover').checked = !!this.settings.inlineWhyOnHover;
  document.getElementById('auto-expand-reasoning-once').checked = !!this.settings.autoExpandReasoningOnce;

    // Notifications
    document.getElementById('enable-notifications').checked = this.settings.enableNotifications !== false;
    document.getElementById('notify-available').checked = this.settings.notifyAvailable || false;

    // Data & Privacy
    document.getElementById('anonymous-analytics').checked = this.settings.anonymousAnalytics || false;
  }

  /**
   * Setup event listeners
   */
  setupEventListeners() {
    // Save all settings button
    document.getElementById('save-all-settings').addEventListener('click', () => {
      this.saveAllSettings();
    });

    // Custom keywords
    document.getElementById('add-keyword').addEventListener('click', () => {
      this.addKeyword();
    });

    document.getElementById('keyword-input').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        this.addKeyword();
      }
    });

    // Action buttons
    document.getElementById('clear-cache').addEventListener('click', () => {
      this.clearCache();
    });

    document.getElementById('export-settings').addEventListener('click', () => {
      this.exportSettings();
    });

    document.getElementById('import-settings').addEventListener('click', () => {
      this.importSettings();
    });

    // Footer links
    document.getElementById('view-github').addEventListener('click', () => {
      chrome.tabs.create({ url: 'https://github.com/issuealert/extension' });
    });

    document.getElementById('report-issue').addEventListener('click', () => {
      chrome.tabs.create({ url: 'https://github.com/issuealert/extension/issues' });
    });

    // Auto-save for some settings
    const autoSaveElements = [
      'sensitivity-select', 'stale-threshold', 'ignore-maintainers',
      'show-confidence', 'enable-tooltips', 'indicator-position',
  'show-inline-why', 'inline-why-on-hover', 'auto-expand-reasoning-once',
      'enable-notifications', 'notify-available', 'anonymous-analytics'
    ];

    autoSaveElements.forEach(id => {
      const element = document.getElementById(id);
      const eventType = element.type === 'checkbox' ? 'change' : 'input';
      
      element.addEventListener(eventType, () => {
        // Debounce auto-save
        clearTimeout(this.autoSaveTimeout);
        this.autoSaveTimeout = setTimeout(() => {
          this.saveAllSettings(true); // Silent save
        }, 1000);
      });
    });
  }

  /**
   * Update UI with current values
   */
  updateUI() {
    // Update stats display
    document.getElementById('total-analyzed').textContent = this.stats.issuesAnalyzed || 0;
    
    const timesSaved = this.stats.timesSaved || 0;
    const hoursSaved = Math.round(timesSaved * 2 / 60 * 10) / 10; // Assume 2 minutes saved per issue
    document.getElementById('total-saved').textContent = `${hoursSaved}h`;
  }

  /**
   * Render custom keywords list
   */
  renderKeywords() {
    const container = document.getElementById('keywords-list');
    const keywords = this.settings.customKeywords || [];
    
    container.innerHTML = '';
    
    keywords.forEach((keyword, index) => {
      const keywordElement = document.createElement('div');
      keywordElement.className = 'keyword-tag';
      keywordElement.innerHTML = `
        <span class="keyword-text">${keyword}</span>
        <button class="keyword-remove" data-index="${index}">×</button>
      `;
      
      keywordElement.querySelector('.keyword-remove').addEventListener('click', () => {
        this.removeKeyword(index);
      });
      
      container.appendChild(keywordElement);
    });
  }

  /**
   * Add new custom keyword
   */
  addKeyword() {
    const input = document.getElementById('keyword-input');
    const keyword = input.value.trim();
    
    if (!keyword) return;
    
    const customKeywords = this.settings.customKeywords || [];
    
    // Check for duplicates
    if (customKeywords.includes(keyword) || this.defaultKeywords.includes(keyword)) {
      this.showToast('Keyword already exists', 'error');
      return;
    }
    
    customKeywords.push(keyword);
    this.settings.customKeywords = customKeywords;
    
    input.value = '';
    this.renderKeywords();
    this.showToast('Keyword added', 'success');
  }

  /**
   * Remove custom keyword
   */
  removeKeyword(index) {
    const customKeywords = this.settings.customKeywords || [];
    customKeywords.splice(index, 1);
    this.settings.customKeywords = customKeywords;
    
    this.renderKeywords();
    this.showToast('Keyword removed', 'success');
  }

  /**
   * Save all settings
   */
  async saveAllSettings(silent = false) {
    try {
      // Collect all settings from UI
      const newSettings = {
        sensitivity: document.getElementById('sensitivity-select').value,
        staleThreshold: parseInt(document.getElementById('stale-threshold').value) || 30,
        ignoreMaintainers: document.getElementById('ignore-maintainers').checked,
  githubToken: document.getElementById('github-token').value.trim(),
  useLocalNLP: document.getElementById('use-local-nlp').checked,
        customKeywords: this.settings.customKeywords || [],
        showConfidenceScore: document.getElementById('show-confidence').checked,
        enableTooltips: document.getElementById('enable-tooltips').checked,
        indicatorPosition: document.getElementById('indicator-position').value,
  showInlineWhyByDefault: document.getElementById('show-inline-why').checked,
  inlineWhyOnHover: document.getElementById('inline-why-on-hover').checked,
  autoExpandReasoningOnce: document.getElementById('auto-expand-reasoning-once').checked,
        enableNotifications: document.getElementById('enable-notifications').checked,
        notifyAvailable: document.getElementById('notify-available').checked,
        anonymousAnalytics: document.getElementById('anonymous-analytics').checked
      };

      // Send to background script
      const response = await this.sendMessage({
        type: 'UPDATE_SETTINGS',
        data: newSettings
      });

      if (response.success) {
        this.settings = newSettings;
        if (!silent) {
          this.showToast('Settings saved successfully', 'success');
        }
      } else {
        this.showToast('Failed to save settings', 'error');
      }
    } catch (error) {
      console.error('Failed to save settings:', error);
      this.showToast('Failed to save settings', 'error');
    }
  }

  /**
   * Clear cache
   */
  async clearCache() {
    try {
      const response = await this.sendMessage({ type: 'CLEAR_CACHE' });
      
      if (response.success) {
        this.showToast('Cache cleared successfully', 'success');
      } else {
        this.showToast('Failed to clear cache', 'error');
      }
    } catch (error) {
      console.error('Failed to clear cache:', error);
      this.showToast('Failed to clear cache', 'error');
    }
  }

  /**
   * Export settings to JSON file
   */
  exportSettings() {
    const dataStr = JSON.stringify(this.settings, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    
    const link = document.createElement('a');
    link.href = url;
    link.download = 'issuealert-settings.json';
    link.click();
    
    URL.revokeObjectURL(url);
    this.showToast('Settings exported', 'success');
  }

  /**
   * Import settings from JSON file
   */
  importSettings() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    
    input.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const importedSettings = JSON.parse(e.target.result);
          this.settings = { ...this.settings, ...importedSettings };
          this.setupUI();
          this.saveAllSettings();
          this.showToast('Settings imported successfully', 'success');
        } catch (error) {
          this.showToast('Invalid settings file', 'error');
        }
      };
      reader.readAsText(file);
    };
    
    input.click();
  }

  /**
   * Show toast notification
   */
  showToast(text, type = 'info') {
    const toast = document.getElementById('toast');
    const toastIcon = toast.querySelector('.toast-icon');
    const toastText = toast.querySelector('.toast-text');
    
    // Set icon based on type
    const icons = {
      'success': '✅',
      'error': '❌',
      'info': 'ℹ️'
    };
    
    toastIcon.textContent = icons[type] || icons.info;
    toastText.textContent = text;
    toast.className = `toast ${type}`;
    toast.style.display = 'flex';
    
    // Auto-hide after 3 seconds
    setTimeout(() => {
      toast.style.display = 'none';
    }, 3000);
  }

  /**
   * Send message to background script
   */
  sendMessage(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError);
        } else {
          resolve(response);
        }
      });
    });
  }
}

// Initialize options page when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  new IssueAlertOptions();
});
