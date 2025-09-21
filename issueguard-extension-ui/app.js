// IssueGuard Extension Demo JavaScript

class IssueGuardDemo {
  constructor() {
    this.currentView = 'issues-list';
    this.settings = {
      sensitivity: 2,
      showConfidenceScore: true,
      enableNotifications: true,
      autoRefresh: false,
      customKeywords: ['working on', 'taking this', 'assigned myself']
    };
    
    this.init();
  }

  init() {
    this.setupNavigation();
    this.setupIssueInteractions();
    this.setupExtensionPopup();
    this.setupSettings();
    this.setupAnimations();
  }

  // Navigation between views
  setupNavigation() {
    const navButtons = document.querySelectorAll('.nav-btn');
    const viewContainers = document.querySelectorAll('.view-container');

    console.log('Setting up navigation:', navButtons.length, 'buttons found');

    navButtons.forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const targetView = btn.getAttribute('data-view');
        
        console.log('Navigation clicked:', targetView);
        
        // Update active nav button
        navButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        
        // Show target view
        viewContainers.forEach(view => {
          view.classList.remove('active');
          if (view.id === targetView) {
            view.classList.add('active');
            console.log('Showing view:', targetView);
          }
        });
        
        this.currentView = targetView;
        
        // Trigger view-specific animations
        setTimeout(() => {
          this.animateViewTransition(targetView);
        }, 50);
      });
    });
  }

  // Issue list interactions
  setupIssueInteractions() {
    // Tooltip functionality - Fixed implementation
    const issueItems = document.querySelectorAll('.issue-item');
    
    console.log('Setting up issue interactions for', issueItems.length, 'items');
    
    issueItems.forEach((item, index) => {
      const statusIndicator = item.querySelector('.status-indicator');
      const tooltip = item.querySelector('.issue-tooltip');
      let tooltipTimeout;

      if (statusIndicator && tooltip) {
        // Mouse enter on the entire issue item
        item.addEventListener('mouseenter', () => {
          clearTimeout(tooltipTimeout);
          console.log('Showing tooltip for issue', index);
          
          // Position tooltip properly
          const rect = item.getBoundingClientRect();
          tooltip.style.position = 'absolute';
          tooltip.style.left = '0px';
          tooltip.style.top = '100%';
          tooltip.style.zIndex = '1000';
          
          tooltipTimeout = setTimeout(() => {
            tooltip.style.opacity = '1';
            tooltip.style.visibility = 'visible';
            tooltip.style.transform = 'translateY(0)';
          }, 200);
        });

        item.addEventListener('mouseleave', () => {
          clearTimeout(tooltipTimeout);
          console.log('Hiding tooltip for issue', index);
          tooltip.style.opacity = '0';
          tooltip.style.visibility = 'hidden';
          tooltip.style.transform = 'translateY(-10px)';
        });

        // Also add hover specifically to status indicator
        statusIndicator.addEventListener('mouseenter', (e) => {
          e.stopPropagation();
          statusIndicator.style.transform = 'scale(1.1)';
        });

        statusIndicator.addEventListener('mouseleave', () => {
          statusIndicator.style.transform = 'scale(1)';
        });
      }
    });

    // Status indicator click animations
    const statusIndicators = document.querySelectorAll('.status-indicator');
    statusIndicators.forEach(indicator => {
      indicator.addEventListener('click', (e) => {
        e.stopPropagation();
        
        // Create ripple effect
        const ripple = document.createElement('div');
        ripple.className = 'ripple-effect';
        ripple.style.position = 'absolute';
        ripple.style.width = '40px';
        ripple.style.height = '40px';
        ripple.style.background = 'rgba(255, 255, 255, 0.3)';
        ripple.style.borderRadius = '50%';
        ripple.style.transform = 'scale(0)';
        ripple.style.animation = 'ripple 0.6s linear';
        ripple.style.pointerEvents = 'none';
        ripple.style.zIndex = '1001';
        
        const rect = indicator.getBoundingClientRect();
        const container = indicator.closest('.issue-item');
        const containerRect = container.getBoundingClientRect();
        
        ripple.style.left = (rect.left - containerRect.left + rect.width / 2 - 20) + 'px';
        ripple.style.top = (rect.top - containerRect.top + rect.height / 2 - 20) + 'px';
        
        container.style.position = 'relative';
        container.appendChild(ripple);
        
        setTimeout(() => {
          if (container.contains(ripple)) {
            container.removeChild(ripple);
          }
        }, 600);
      });
    });

    // Expand details button
    const expandBtn = document.querySelector('.expand-details-btn');
    const detailsPanel = document.querySelector('.issue-guard-details');
    
    if (expandBtn && detailsPanel) {
      expandBtn.addEventListener('click', () => {
        const isCollapsed = detailsPanel.classList.contains('collapsed');
        
        if (isCollapsed) {
          detailsPanel.classList.remove('collapsed');
          expandBtn.innerHTML = '<i class="fas fa-chart-up"></i> Hide Details';
          
          // Animate confidence bar
          setTimeout(() => {
            const confidenceFill = document.querySelector('.confidence-fill');
            if (confidenceFill) {
              confidenceFill.style.width = '0%';
              setTimeout(() => {
                confidenceFill.style.width = '95%';
              }, 100);
            }
          }, 200);
        } else {
          detailsPanel.classList.add('collapsed');
          expandBtn.innerHTML = '<i class="fas fa-chart-line"></i> Show Details';
        }
      });
    }
  }

  // Extension popup interactions
  setupExtensionPopup() {
    // Toggle switches
    const toggleSwitches = document.querySelectorAll('.toggle-switch');
    
    console.log('Setting up popup toggles:', toggleSwitches.length);
    
    toggleSwitches.forEach((toggle, index) => {
      toggle.addEventListener('click', () => {
        const wasActive = toggle.classList.contains('active');
        toggle.classList.toggle('active');
        
        console.log('Toggle', index, 'clicked, now:', toggle.classList.contains('active'));
        
        // Update settings based on toggle
        const settingRow = toggle.closest('.setting-toggle');
        const settingText = settingRow.querySelector('span').textContent;
        
        if (settingText.includes('confidence')) {
          this.settings.showConfidenceScore = toggle.classList.contains('active');
        } else if (settingText.includes('notifications')) {
          this.settings.enableNotifications = toggle.classList.contains('active');
        } else if (settingText.includes('refresh')) {
          this.settings.autoRefresh = toggle.classList.contains('active');
        }
        
        // Animate toggle with improved feedback
        const slider = toggle.querySelector('.toggle-slider');
        if (slider) {
          slider.style.transform = toggle.classList.contains('active') 
            ? 'translateX(20px)' 
            : 'translateX(0px)';
        }
      });
    });

    // Stats counter animation
    this.animateStatsCounters();

    // Settings button in popup
    const settingsBtn = document.querySelector('.popup-actions .btn--secondary');
    if (settingsBtn) {
      settingsBtn.addEventListener('click', () => {
        // Switch to settings view
        const settingsNavBtn = document.querySelector('[data-view="settings"]');
        if (settingsNavBtn) {
          settingsNavBtn.click();
        }
      });
    }
  }

  // Settings page interactions
  setupSettings() {
    // Sensitivity slider
    const sensitivitySlider = document.querySelector('.slider');
    const sliderLabels = document.querySelectorAll('.slider-labels span');
    
    console.log('Setting up slider with', sliderLabels.length, 'labels');
    
    if (sensitivitySlider && sliderLabels.length > 0) {
      sensitivitySlider.addEventListener('input', (e) => {
        const value = parseInt(e.target.value);
        this.settings.sensitivity = value;
        
        console.log('Slider changed to:', value);
        
        // Update label styling
        sliderLabels.forEach((label, index) => {
          label.classList.remove('active');
          if (index === value - 1) {
            label.classList.add('active');
            console.log('Label', index, 'is now active');
          }
        });
      });
    }

    // Checkboxes
    const checkboxes = document.querySelectorAll('input[type="checkbox"]');
    checkboxes.forEach((checkbox, index) => {
      checkbox.addEventListener('change', () => {
        const label = checkbox.closest('.checkbox-label');
        const checkmark = label.querySelector('.checkmark');
        
        console.log('Checkbox', index, 'changed to:', checkbox.checked);
        
        if (checkbox.checked) {
          checkmark.style.background = 'var(--status-available)';
          checkmark.style.borderColor = 'var(--status-available)';
        } else {
          checkmark.style.background = 'var(--github-bg-tertiary)';
          checkmark.style.borderColor = 'var(--github-border)';
        }
      });
    });

    // Keyword management
    const keywordInput = document.querySelector('.keywords-input input');
    
    if (keywordInput) {
      keywordInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter' && keywordInput.value.trim()) {
          this.addKeywordTag(keywordInput.value.trim());
          keywordInput.value = '';
        }
      });
    }

    // Remove keyword functionality
    this.setupKeywordRemoval();

    // Settings buttons
    const saveBtn = document.querySelector('.settings-actions .btn--primary');
    const resetBtn = document.querySelector('.settings-actions .btn--secondary');
    
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        this.saveSettings();
      });
    }
    
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        this.resetSettings();
      });
    }
  }

  // Animations and transitions
  setupAnimations() {
    // Add ripple animation CSS
    const style = document.createElement('style');
    style.textContent = `
      @keyframes ripple {
        to {
          transform: scale(4);
          opacity: 0;
        }
      }
      
      @keyframes fadeInUp {
        from {
          opacity: 0;
          transform: translateY(20px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
      
      @keyframes slideInRight {
        from {
          opacity: 0;
          transform: translateX(20px);
        }
        to {
          opacity: 1;
          transform: translateX(0);
        }
      }
      
      @keyframes pulse {
        0% { transform: scale(1); }
        50% { transform: scale(1.05); }
        100% { transform: scale(1); }
      }
      
      .animate-fade-in-up {
        animation: fadeInUp 0.6s ease-out;
      }
      
      .animate-slide-in-right {
        animation: slideInRight 0.5s ease-out;
      }
      
      .animate-pulse {
        animation: pulse 2s infinite;
      }
      
      .ripple-effect {
        animation: ripple 0.6s linear;
      }
    `;
    document.head.appendChild(style);

    // Intersection Observer for scroll animations
    this.setupScrollAnimations();
  }

  // Animate view transitions
  animateViewTransition(viewId) {
    const view = document.getElementById(viewId);
    if (!view) return;
    
    const elements = view.querySelectorAll('.issue-item, .stat-card, .settings-section, .detail-card');
    
    elements.forEach((el, index) => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(20px)';
      
      setTimeout(() => {
        el.style.transition = 'all 0.6s ease-out';
        el.style.opacity = '1';
        el.style.transform = 'translateY(0)';
      }, index * 50);
    });
  }

  // Animate stats counters
  animateStatsCounters() {
    const statNumbers = document.querySelectorAll('.stat-number');
    const stats = [1247, 38, 94.2];
    
    statNumbers.forEach((stat, index) => {
      const targetValue = stats[index];
      let currentValue = 0;
      const increment = targetValue / 30;
      const isDecimal = targetValue % 1 !== 0;
      
      const timer = setInterval(() => {
        currentValue += increment;
        if (currentValue >= targetValue) {
          currentValue = targetValue;
          clearInterval(timer);
        }
        
        stat.textContent = isDecimal 
          ? currentValue.toFixed(1) + '%'
          : Math.floor(currentValue).toLocaleString();
      }, 50);
    });
  }

  // Setup scroll animations
  setupScrollAnimations() {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('animate-fade-in-up');
        }
      });
    }, {
      threshold: 0.1,
      rootMargin: '0px 0px -50px 0px'
    });

    // Observe elements for animation
    document.querySelectorAll('.issue-item, .detail-card, .settings-section').forEach(el => {
      observer.observe(el);
    });
  }

  // Keyword management
  addKeywordTag(keyword) {
    const keywordTags = document.querySelector('.keyword-tags');
    
    if (keywordTags && !this.settings.customKeywords.includes(keyword)) {
      this.settings.customKeywords.push(keyword);
      
      const tag = document.createElement('span');
      tag.className = 'keyword-tag';
      tag.innerHTML = `${keyword} <i class="fas fa-times"></i>`;
      
      // Add remove functionality
      tag.querySelector('i').addEventListener('click', () => {
        this.removeKeywordTag(keyword, tag);
      });
      
      keywordTags.appendChild(tag);
      
      // Animate in
      tag.style.opacity = '0';
      tag.style.transform = 'scale(0.8)';
      setTimeout(() => {
        tag.style.transition = 'all 0.3s ease-out';
        tag.style.opacity = '1';
        tag.style.transform = 'scale(1)';
      }, 10);
    }
  }

  removeKeywordTag(keyword, tagElement) {
    const index = this.settings.customKeywords.indexOf(keyword);
    if (index > -1) {
      this.settings.customKeywords.splice(index, 1);
    }
    
    // Animate out
    tagElement.style.transition = 'all 0.3s ease-out';
    tagElement.style.opacity = '0';
    tagElement.style.transform = 'scale(0.8)';
    
    setTimeout(() => {
      if (tagElement.parentNode) {
        tagElement.remove();
      }
    }, 300);
  }

  setupKeywordRemoval() {
    const removeButtons = document.querySelectorAll('.keyword-tag i');
    removeButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const tag = btn.closest('.keyword-tag');
        const keyword = tag.textContent.trim().replace('×', '');
        this.removeKeywordTag(keyword, tag);
      });
    });
  }

  // Settings management
  saveSettings() {
    // Simulate saving settings
    const saveBtn = document.querySelector('.settings-actions .btn--primary');
    if (!saveBtn) return;
    
    const originalText = saveBtn.textContent;
    
    saveBtn.textContent = 'Saving...';
    saveBtn.disabled = true;
    
    setTimeout(() => {
      saveBtn.textContent = 'Saved!';
      saveBtn.style.background = 'var(--status-available)';
      
      setTimeout(() => {
        saveBtn.textContent = originalText;
        saveBtn.disabled = false;
        saveBtn.style.background = '';
      }, 2000);
    }, 1000);
    
    console.log('Settings saved:', this.settings);
  }

  resetSettings() {
    // Reset to defaults
    this.settings = {
      sensitivity: 2,
      showConfidenceScore: true,
      enableNotifications: true,
      autoRefresh: false,
      customKeywords: ['working on', 'taking this', 'assigned myself']
    };
    
    // Update UI
    const sensitivitySlider = document.querySelector('.slider');
    if (sensitivitySlider) {
      sensitivitySlider.value = 2;
      // Trigger change event
      const event = new Event('input');
      sensitivitySlider.dispatchEvent(event);
    }
    
    // Reset checkboxes
    const checkboxes = document.querySelectorAll('input[type="checkbox"]');
    checkboxes.forEach((checkbox, index) => {
      checkbox.checked = index < 2; // First two checked by default
    });
    
    // Reset toggles in popup
    const toggles = document.querySelectorAll('.toggle-switch');
    toggles.forEach((toggle, index) => {
      if (index < 2) {
        toggle.classList.add('active');
      } else {
        toggle.classList.remove('active');
      }
    });
    
    // Show confirmation
    const resetBtn = document.querySelector('.settings-actions .btn--secondary');
    if (resetBtn) {
      const originalText = resetBtn.textContent;
      resetBtn.textContent = 'Reset Complete!';
      
      setTimeout(() => {
        resetBtn.textContent = originalText;
      }, 2000);
    }
  }
}

// Initialize the demo when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
  console.log('DOM loaded, initializing IssueGuard demo...');
  
  const demo = new IssueGuardDemo();
  
  // Add some interactive enhancements
  
  // Smooth scrolling for navigation
  document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', function (e) {
      e.preventDefault();
      const target = document.querySelector(this.getAttribute('href'));
      if (target) {
        target.scrollIntoView({
          behavior: 'smooth',
          block: 'start'
        });
      }
    });
  });
  
  // Add loading states to buttons
  document.querySelectorAll('button').forEach(btn => {
    if (btn.textContent.includes('New issue') || btn.textContent.includes('Save')) {
      btn.addEventListener('click', function(e) {
        if (!this.disabled && !this.classList.contains('nav-btn')) {
          e.preventDefault();
          this.style.opacity = '0.7';
          this.style.transform = 'scale(0.98)';
          
          setTimeout(() => {
            this.style.opacity = '';
            this.style.transform = '';
          }, 150);
        }
      });
    }
  });
  
  // Add hover effects to issue items
  document.querySelectorAll('.issue-item').forEach(item => {
    item.addEventListener('mouseenter', function() {
      this.style.transform = 'translateX(4px)';
    });
    
    item.addEventListener('mouseleave', function() {
      this.style.transform = '';
    });
  });
  
  // Keyboard navigation support
  document.addEventListener('keydown', (e) => {
    // Tab navigation for views
    if (e.altKey) {
      const views = ['issues-list', 'issue-detail', 'extension-popup', 'settings'];
      const currentIndex = views.indexOf(demo.currentView);
      
      if (e.key === 'ArrowRight' && currentIndex < views.length - 1) {
        const nextBtn = document.querySelector(`[data-view="${views[currentIndex + 1]}"]`);
        if (nextBtn) nextBtn.click();
      } else if (e.key === 'ArrowLeft' && currentIndex > 0) {
        const prevBtn = document.querySelector(`[data-view="${views[currentIndex - 1]}"]`);
        if (prevBtn) prevBtn.click();
      }
    }
  });
  
  console.log('🛡️ IssueGuard Demo initialized successfully!');
});