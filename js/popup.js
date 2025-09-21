/**
 * IssueAlert Popup Script
 * Handles popup UI interactions and settings
 */

class IssueAlertPopup {
  constructor() {
    this.settings = {};
    this.stats = {};
    this.init();
  }

  async init() {
    console.log('IssueAlert popup initializing');
    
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
    // Sensitivity slider
    const sensitivitySlider = document.getElementById('sensitivity-slider');
    const sensitivityMap = { 'conservative': 1, 'balanced': 2, 'aggressive': 3 };
    sensitivitySlider.value = sensitivityMap[this.settings.sensitivity] || 2;

    // Checkboxes
    document.getElementById('show-confidence').checked = this.settings.showConfidenceScore !== false;
    document.getElementById('enable-notifications').checked = this.settings.enableNotifications !== false;

    // Stale threshold
    document.getElementById('stale-threshold').value = this.settings.staleThreshold || 30;
  }

  /**
   * Setup event listeners
   */
  setupEventListeners() {
    // Save settings button
    document.getElementById('save-settings').addEventListener('click', () => {
      this.saveSettings();
    });

    // Clear cache button
    document.getElementById('clear-cache').addEventListener('click', () => {
      this.clearCache();
    });

    // Open advanced settings
    document.getElementById('open-options').addEventListener('click', () => {
      chrome.runtime.openOptionsPage();
    });

    // GitHub link
    document.getElementById('view-github').addEventListener('click', () => {
      chrome.tabs.create({ url: 'https://github.com/issuealert/extension' });
    });

    // Real-time setting updates
    document.getElementById('sensitivity-slider').addEventListener('input', (e) => {
      this.updateSensitivityLabel(e.target.value);
    });

    // Auto-save on change for some settings
    const autoSaveElements = ['show-confidence', 'enable-notifications'];
    autoSaveElements.forEach(id => {
      document.getElementById(id).addEventListener('change', () => {
        this.saveSettings();
      });
    });
  }

  /**
   * Update UI with current values
   */
  updateUI() {
    // Update stats display
    document.getElementById('issues-analyzed').textContent = this.stats.issuesAnalyzed || 0;
    
    const timesSaved = this.stats.timesSaved || 0;
    const hoursSaved = Math.round(timesSaved * 2 / 60 * 10) / 10; // Assume 2 minutes saved per issue
    document.getElementById('time-saved').textContent = hoursSaved;

  // Display rolling accuracy from stats if available
  const accuracy = typeof this.stats.accuracy === 'number' ? this.stats.accuracy : 85;
    document.getElementById('accuracy-rate').textContent = `${accuracy}%`;

    // Update sensitivity label
    const sensitivitySlider = document.getElementById('sensitivity-slider');
    this.updateSensitivityLabel(sensitivitySlider.value);
  }

  /**
   * Update sensitivity label based on slider value
   */
  updateSensitivityLabel(value) {
    const labels = {
      '1': 'Conservative - Only obvious assignments',
      '2': 'Balanced - Good mix of accuracy and coverage',  
      '3': 'Aggressive - Catches subtle claims'
    };
    
    // Update tooltip or create a status element
    const slider = document.getElementById('sensitivity-slider');
    slider.title = labels[value] || '';
  }

  /**
   * Save current settings
   */
  async saveSettings() {
    try {
      // Collect settings from UI
      const sensitivityMap = { '1': 'conservative', '2': 'balanced', '3': 'aggressive' };
      const sensitivityValue = document.getElementById('sensitivity-slider').value;
      
      const newSettings = {
        sensitivity: sensitivityMap[sensitivityValue] || 'balanced',
        showConfidenceScore: document.getElementById('show-confidence').checked,
        enableNotifications: document.getElementById('enable-notifications').checked,
        staleThreshold: parseInt(document.getElementById('stale-threshold').value) || 30,
        customKeywords: this.settings.customKeywords || [] // Preserve existing custom keywords
      };

      // Send to background script
      const response = await this.sendMessage({
        type: 'UPDATE_SETTINGS',
        data: newSettings
      });

      if (response.success) {
        this.settings = newSettings;
        this.showStatusMessage('Settings saved successfully', 'success');
      } else {
        this.showStatusMessage('Failed to save settings', 'error');
      }
    } catch (error) {
      console.error('Failed to save settings:', error);
      this.showStatusMessage('Failed to save settings', 'error');
    }
  }

  /**
   * Clear cache
   */
  async clearCache() {
    try {
      const response = await this.sendMessage({ type: 'CLEAR_CACHE' });
      
      if (response.success) {
        this.showStatusMessage('Cache cleared successfully', 'success');
      } else {
        this.showStatusMessage('Failed to clear cache', 'error');
      }
    } catch (error) {
      console.error('Failed to clear cache:', error);
      this.showStatusMessage('Failed to clear cache', 'error');
    }
  }

  /**
   * Show status message
   */
  showStatusMessage(text, type = 'info') {
    const statusMessage = document.getElementById('status-message');
    const statusIcon = statusMessage.querySelector('.status-icon');
    const statusText = statusMessage.querySelector('.status-text');
    
    // Set icon based on type
    const icons = {
      'success': '✅',
      'error': '❌',
      'info': 'ℹ️'
    };
    
    statusIcon.textContent = icons[type] || icons.info;
    statusText.textContent = text;
    statusMessage.className = `status-message ${type}`;
    statusMessage.style.display = 'flex';
    
    // Auto-hide after 3 seconds
    setTimeout(() => {
      statusMessage.style.display = 'none';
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

// Initialize popup when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  new IssueAlertPopup();
});
