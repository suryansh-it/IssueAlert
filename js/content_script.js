/**
 * IssueAlert Content Script
 * Injects UI elements into GitHub pages and handles user interactions
 */

class IssueAlertContent {
  constructor() {
    this.isEnabled = true;
    this.settings = {};
    this.currentPage = this.detectPageType();
    this.analyzedIssues = new Map();
    
    // Initialize
    this.init();
  }

  async init() {
    console.log('IssueAlert content script initializing on:', this.currentPage);
    
    // Load settings
    await this.loadSettings();
    
    // Set up page detection and handling
    this.setupPageHandlers();
    
    // Set up URL change detection (GitHub uses PJAX)
    this.setupUrlChangeDetection();
    
    // Handle initial page load
    this.handlePageLoad();
  }

  /**
   * Detect what type of GitHub page we're on
   */
  detectPageType() {
    const path = window.location.pathname;
    const url = window.location.href;
    
    if (path.includes('/issues') && !path.includes('/issues/')) {
      return 'issues-list';
    } else if (path.match(/\/issues\/\d+$/)) {
      return 'issue-detail';
    } else if (path.includes('/pull/')) {
      return 'pull-request';
    }
    return 'other';
  }

  /**
   * Set up handlers for different page types
   */
  setupPageHandlers() {
    switch (this.currentPage) {
      case 'issues-list':
        this.handleIssuesList();
        break;
      case 'issue-detail':
        this.handleIssueDetail();
        break;
    }
  }

  /**
   * Set up URL change detection for GitHub's PJAX navigation
   */
  setupUrlChangeDetection() {
    let currentUrl = window.location.href;
    
    // Use MutationObserver to detect page changes
    const observer = new MutationObserver(() => {
      if (window.location.href !== currentUrl) {
        currentUrl = window.location.href;
        this.currentPage = this.detectPageType();
        
        // Small delay to let GitHub finish loading
        setTimeout(() => {
          console.log('Page changed to:', this.currentPage);
          this.handlePageLoad();
        }, 500);
      }
    });
    
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  /**
   * Handle page load/change
   */
  handlePageLoad() {
    // Clean up any existing IssueAlert elements
    this.cleanup();
    
    // Handle new page
    this.setupPageHandlers();
  }

  /**
   * Handle issues list page
   */
  async handleIssuesList() {
    console.log('Setting up issues list page');
    
    // Try multiple selectors for maximum compatibility (modern GitHub uses role="grid"/role="row")
    const grid = document.querySelector('[aria-label="Issues"]') || document.querySelector('div[role="grid"]');
    let issueRows = grid
      ? grid.querySelectorAll('[role="row"]')
      : document.querySelectorAll('[role="row"], .js-issue-row, .Box-row');
  if (issueRows.length === 0) {
      // More resilient: wait for issue links to appear, then synthesize rows from link containers
      await this.waitForElement('div[aria-label="Issues"], div[role="grid"], a[href*="/issues/"]:not([href$="/issues"]):not([href*="/issues/new"])', 15000);
      // Try again common row containers
      const freshGrid = document.querySelector('[aria-label="Issues"]') || document.querySelector('div[role="grid"]');
      issueRows = freshGrid
        ? freshGrid.querySelectorAll('[role="row"]')
        : document.querySelectorAll('[role="row"], .js-issue-row, .Box-row');
      if (issueRows.length === 0) {
        // Final fallback: grab all issue-number links anywhere on the page
    const links = this.findIssueAnchors();
        const rowsSet = new Set();
        links.forEach(l => {
          const row = l.closest('[role="row"], .js-issue-row, .Box-row, li, div');
          if (row) rowsSet.add(row);
        });
        issueRows = Array.from(rowsSet);
      }
      if (!issueRows || issueRows.length === 0) {
    console.warn('IssueAlert: No issue rows found after waiting. Skipping analysis.');
        return;
      }
    }
  console.debug('IssueAlert: initial detected rows:', issueRows.length);

    // Setup viewport-only processing
    const pendingRows = new Set();
    const processed = this.analyzedIssues; // reuse map to avoid duplicates

    const processVisibleRows = this.debounce(async () => {
      if (pendingRows.size === 0) return;
      const rows = Array.from(pendingRows);
      pendingRows.clear();

      const issues = rows
        .map(row => {
          const data = this.extractIssueFromRow(row);
          if (!data) return null;
          if (processed.has(data.number)) return null;
          return data;
        })
        .filter(Boolean);

      if (issues.length === 0) return;

      const pathParts = window.location.pathname.split('/');
      const owner = pathParts[1];
      const repo = pathParts[2];

      try {
        const response = await this.sendMessage({
          type: 'ANALYZE_ISSUES_BULK',
          data: { owner, repo, issues }
        });
        if (response.success) {
          this.displayBulkResults(response.data);
          // Mark processed
          issues.forEach(it => processed.set(it.number, true));
        }
      } catch (err) {
        console.error('IssueAlert: bulk analyze failed', err);
      }
    }, 200);

  const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          pendingRows.add(entry.target);
        }
      }
      processVisibleRows();
  }, { root: null, threshold: 0, rootMargin: '200px 0px 200px 0px' });

    issueRows.forEach(row => {
      io.observe(row);
      // Seed initial batch if already visible
      if (this.isElementInViewport(row)) {
        pendingRows.add(row);
      }
    });
    // Kick a first pass soon after observers attach
    setTimeout(() => processVisibleRows(), 50);

    // Observe list container for new rows (PJAX/infinite scroll)
    const listContainer = document.querySelector('[aria-label="Issues"], div[aria-label="Issues"], div[role="grid"], .js-navigation-container, .js-check-all-container, .js-issue-list');
    if (listContainer) {
      const mo = new MutationObserver(() => {
        const newRows = document.querySelectorAll('[role="row"], .js-issue-row, .Box-row');
        newRows.forEach(r => io.observe(r));
      });
      mo.observe(listContainer, { childList: true, subtree: true });
    } else {
      // Broad fallback observer: watch for anchors getting injected later
      const mo2 = new MutationObserver(() => {
        const anchors = this.findIssueAnchors();
        anchors.forEach(a => {
          const row = a.closest('[role="row"], .js-issue-row, .Box-row, li, div');
          if (row) io.observe(row);
        });
      });
      mo2.observe(document.body, { childList: true, subtree: true });
    }
  }

  /**
   * Handle individual issue detail page
   */
  async handleIssueDetail() {
    console.log('Setting up issue detail page');
    
    // Wait for issue content to load
    await this.waitForElement('.gh-header-title, h1.js-issue-title');
    
    // Extract issue info from URL and page
    const pathParts = window.location.pathname.split('/');
    const owner = pathParts[1];
    const repo = pathParts[2];
    const issueNumber = parseInt(pathParts[4]);
    
    if (!owner || !repo || !issueNumber) return;
    
    console.log(`Analyzing issue ${owner}/${repo}#${issueNumber}`);
    
    try {
      // Request analysis from background script
      const response = await this.sendMessage({
        type: 'ANALYZE_ISSUE',
        data: { owner, repo, issueNumber }
      });
      
      if (response.success) {
        this.displayIssueAnalysis(response.data);
      } else if (response.fallback) {
        this.displayIssueAnalysis(response.fallback);
      }
    } catch (error) {
      console.error('Failed to analyze issue:', error);
    }
  }

  /**
   * Extract issue data from a row in the issues list
   */
  extractIssueFromRow(row) {
    try {
  const titleLink = row.querySelector('a[href*="/issues/"]:not([href*="/pull/"]):not([href$="/issues"]):not([href*="/issues/new"])');
      if (!titleLink) return null;
      
      const href = titleLink.getAttribute('href');
  const match = href.match(/\/issues\/(\d+)(?:$|[?#\/])/);
      if (!match) return null;
      
      const number = parseInt(match[1]);
      const title = titleLink.textContent.trim();
      
      // Check for official assignment
      const assigneeImg = row.querySelector('.avatar[alt*="@"]');
      const assignee = assigneeImg ? {
        login: assigneeImg.getAttribute('alt').replace('@', '')
      } : null;
      
      // Extract labels if present
      const labels = Array.from(row.querySelectorAll('.labels .IssueLabel, .labels a[href*="/labels/"], .IssueLabel')).map(el => el.textContent.trim());

      return {
        number,
        title,
        assignee,
        labels,
        html_url: href
      };
    } catch (error) {
      console.error('Error extracting issue data:', error);
      return null;
    }
  }

  /**
   * Display bulk analysis results on issues list
   */
  displayBulkResults(results) {
    Object.entries(results).forEach(([issueNumber, analysis]) => {
  // Remove any prior indicators for this issue to avoid duplicates in alternate containers
  this.removeIndicatorsForIssue(issueNumber);
  const issueRow = this.findIssueRow(issueNumber);
      if (issueRow) {
  this.addStatusIndicator(issueRow, analysis);
      }
    });
  }

  /**
   * Find issue row by number
   */
  findIssueRow(issueNumber) {
  const titleLinks = this.findIssueAnchors();
    
    for (const link of titleLinks) {
      const href = link.getAttribute('href');
      if (href && href.includes(`/issues/${issueNumber}`)) {
        return link.closest('[role="row"], .js-issue-row, .Box-row')
          || link.closest('li, article, section, div');
      }
    }
    
    return null;
  }

  /**
   * Add status indicator to issue row
   */
  addStatusIndicator(row, analysis) {
    // Remove any existing indicators
    const existingIndicator = row.querySelector('.issuealert-indicator');
    if (existingIndicator) existingIndicator.remove();
    
    // Create status indicator
    const indicator = document.createElement('div');
    indicator.className = 'issuealert-indicator';
    indicator.setAttribute('data-status', analysis.status);
    
    const statusIcon = this.getStatusIcon(analysis.status);
    const statusText = this.getStatusText(analysis.status, analysis.confidence);
    
    indicator.innerHTML = `
      <span class="issuealert-icon">${statusIcon}</span>
      ${this.settings.showConfidenceScore ? `<span class="issuealert-confidence">${Math.round(analysis.confidence)}%</span>` : ''}
    `;
    // Prevent native title tooltips on our indicator
    indicator.setAttribute('title', '');
    indicator.querySelectorAll('*').forEach(el => {
      el.setAttribute('title','');
      // Remove GH hovercard triggers on our subtree
      el.removeAttribute('data-hovercard-type');
      el.removeAttribute('aria-label');
    });
    
    // Add tooltip if enabled
    const hoverOpensInline = !!this.settings.inlineWhyOnHover;
  if (this.settings.enableTooltips !== false && !hoverOpensInline) {
      const tooltip = this.createTooltip(analysis);
      indicator.appendChild(tooltip);
      this.setupTooltipEvents(indicator, tooltip, row, analysis);
    }

    // Inline reasoning toggle button (list row)
    const showInline = this.settings.showInlineWhyByDefault !== false;
    let toggle;
    if (showInline) {
      toggle = document.createElement('button');
      toggle.className = 'issuealert-inline-toggle';
      toggle.textContent = 'Why?';
      indicator.appendChild(toggle);
    }

    // Container for inline details (initially hidden)
    let inlineDetails = row.querySelector('.issuealert-inline-details');
    if (!inlineDetails) {
      inlineDetails = document.createElement('div');
      inlineDetails.className = 'issuealert-inline-details';
      inlineDetails.style.display = 'none';
      // Insert after title area inside the row
      row.appendChild(inlineDetails);
    }

    const expandInline = async (e) => {
      if (e) { e.stopPropagation(); e.preventDefault(); }
      const isVisible = inlineDetails.style.display !== 'none';
      if (isVisible) {
        inlineDetails.style.display = 'none';
        if (toggle) toggle.textContent = 'Why?';
  document.body.classList.remove('issuealert-inline-open');
        return;
      }
      if (toggle) { toggle.disabled = true; toggle.textContent = '…'; }

      // If we only have quick analysis, fetch full analysis for richer reasoning
      const pathParts = window.location.pathname.split('/');
      const owner = pathParts[1];
      const repo = pathParts[2];
  const titleLink = row.querySelector('a[href*="/issues/"]:not([href*="/pull/"]):not([href$="/issues"]):not([href*="/issues/new"])') || this.findIssueAnchors().find(a => row.contains(a));
  const href = titleLink ? titleLink.getAttribute('href') : '';
  const match = href && href.match(/\/issues\/(\d+)(?:$|[?#\/])/);
      const issueNumber = match ? parseInt(match[1]) : null;

      let full = analysis;
      if (issueNumber) {
        try {
          const resp = await this.sendMessage({ type: 'ANALYZE_ISSUE', data: { owner, repo, issueNumber } });
          if (resp && resp.success && resp.data) {
            full = resp.data;
          } else if (resp && resp.fallback) {
            full = resp.fallback;
          }
        } catch {}
      }

      // Render inline details
      inlineDetails.innerHTML = this.renderInlineDetails(full);
      inlineDetails.style.display = 'block';
  document.body.classList.add('issuealert-inline-open');
      if (toggle) { toggle.textContent = 'Hide'; toggle.disabled = false; }
    };

    if (toggle) {
      toggle.addEventListener('click', expandInline);
    }

    if (hoverOpensInline) {
      // Open/close inline panel on indicator hover
      let hoverTimeout;
      indicator.addEventListener('mouseenter', () => {
        clearTimeout(hoverTimeout);
        // If not visible, expand inline reasoning
        if (inlineDetails.style.display === 'none') {
          expandInline();
        }
      });
      indicator.addEventListener('mouseleave', () => {
        hoverTimeout = setTimeout(() => {
          // Hide when mouse leaves indicator area
          if (inlineDetails.style.display !== 'none') {
            inlineDetails.style.display = 'none';
            document.body.classList.remove('issuealert-inline-open');
            if (toggle) toggle.textContent = 'Why?';
          }
        }, 200);
      });
    }

    // Auto-expand once per page if enabled
    if (this.settings.autoExpandReasoningOnce && !document.querySelector('[data-issuealert-autoexpanded="true"]')) {
      row.setAttribute('data-issuealert-autoexpanded', 'true');
      // defer to allow layout
      setTimeout(() => { expandInline(); }, 50);
    }

    // Insert right after the issue title link to avoid overlapping GitHub right-side icons
    const anchors = this.findIssueAnchors();
    const anchorInRow = anchors.find(a => row.contains(a));
    if (anchorInRow && anchorInRow.parentElement) {
      anchorInRow.parentElement.insertBefore(indicator, anchorInRow.nextSibling);
    } else {
      row.appendChild(indicator);
    }
    row.setAttribute('data-issuealert-indicator', 'true');

    // Prevent clicks on indicator background from triggering navigation, but allow inner controls
    indicator.addEventListener('click', (e) => {
      if (e.target === indicator) {
        e.stopPropagation();
        e.preventDefault();
      }
    });
  }

  /**
   * Display analysis for individual issue page
   */
  displayIssueAnalysis(analysis) {
    // Remove any existing banners
    const existingBanner = document.querySelector('.issuealert-banner');
    if (existingBanner) existingBanner.remove();
    
    // Create status banner
    const banner = document.createElement('div');
    banner.className = 'issuealert-banner';
    banner.setAttribute('data-status', analysis.status);
    
    const statusIcon = this.getStatusIcon(analysis.status);
    const statusText = this.getStatusText(analysis.status, analysis.confidence);
    
  banner.innerHTML = `
      <div class="issuealert-banner-content">
        <div class="issuealert-banner-main">
          <span class="issuealert-banner-icon">${statusIcon}</span>
          <span class="issuealert-banner-text">${statusText}</span>
      <span class="issuealert-confidence-badge">${Math.round(analysis.confidence)}% available</span>
        </div>
        ${this.createDetailPanel(analysis)}
      </div>
    `;
    
    // Insert banner after issue header
    const issueHeader = document.querySelector('.gh-header, .js-issue-header');
    if (issueHeader) {
      issueHeader.insertAdjacentElement('afterend', banner);
    }
    
    // Setup expand/collapse for detail panel
    this.setupDetailPanel(banner);
  }

  /**
   * Create detailed analysis panel
   */
  createDetailPanel(analysis) {
    const details = analysis.details || {};
    const reasoning = details.reasoning || [];
    
    let detailsHtml = `
      <div class="issuealert-details" style="display: none;">
        <h4>Analysis Details</h4>
    `;
    
    if (reasoning.length > 0) {
      detailsHtml += `
        <div class="issuealert-reasoning">
          <strong>Reasoning:</strong>
          <ul>
            ${reasoning.map(reason => `<li>${reason}</li>`).join('')}
          </ul>
        </div>
      `;
    }
    
    if (details.lastClaim) {
      const claimDate = new Date(details.lastClaim.created_at).toLocaleDateString();
      detailsHtml += `
        <div class="issuealert-claim">
          <strong>Last Claim:</strong> @${details.lastClaim.user.login} on ${claimDate}
        </div>
      `;
    }
    
    if (details.linkedPRs && details.linkedPRs.length > 0) {
      detailsHtml += `
        <div class="issuealert-prs">
          <strong>Linked PRs:</strong>
          ${details.linkedPRs.map(pr => `<a href="${pr.html_url}" target="_blank">#${pr.number}</a>`).join(', ')}
        </div>
      `;
    }
    
    detailsHtml += `
        <button class="issuealert-toggle-details">Show Details</button>
      </div>
    `;
    
    return detailsHtml;
  }

  /**
   * Setup detail panel expand/collapse
   */
  setupDetailPanel(banner) {
    const toggleButton = banner.querySelector('.issuealert-toggle-details');
    const detailsPanel = banner.querySelector('.issuealert-details');
    
    if (toggleButton && detailsPanel) {
      toggleButton.addEventListener('click', () => {
        const isVisible = detailsPanel.style.display !== 'none';
        detailsPanel.style.display = isVisible ? 'none' : 'block';
        toggleButton.textContent = isVisible ? 'Show Details' : 'Hide Details';
      });
    }
  }

  /**
   * Create tooltip element
   */
  createTooltip(analysis) {
    const tooltip = document.createElement('div');
    tooltip.className = 'issuealert-tooltip';
    
    const details = analysis.details || {};
  let reasoning = (details.reasoning || []).filter(r => typeof r === 'string' && !/failed|error/i.test(r));
    const lastCommentAt = details.lastCommentAt || (details.lastClaim && details.lastClaim.created_at);
    const lastCommentStr = lastCommentAt ? new Date(lastCommentAt).toLocaleDateString() : null;
    const phrase = details.lastClaim && details.lastClaim.body ? String(details.lastClaim.body).trim().slice(0, 120).replace(/\s+/g,' ') : null;

    let tooltipContent = `
      <div><strong>${this.getStatusIcon(analysis.status)} ${this.getStatusText(analysis.status, analysis.confidence)}</strong></div>
      <div>Confidence: ${Math.round(analysis.confidence)}%</div>
    `;
    if (reasoning.length > 0) {
      tooltipContent += `<div><small>${reasoning[0]}</small></div>`;
    }
    if (reasoning.length === 0) {
      tooltipContent += `<div><small>Quick scan shown. Hover a moment for full reasoning…</small></div>`;
    }
    if (phrase) {
      tooltipContent += `<div><em>${phrase}${details.lastClaim.body.length > 120 ? '…' : ''}</em></div>`;
    }
    if (lastCommentStr) {
      tooltipContent += `<div><small>Last comment: ${lastCommentStr}</small></div>`;
    }

    tooltip.innerHTML = tooltipContent;
    return tooltip;
  }

  /**
   * Render inline details for list rows
   */
  renderInlineDetails(analysis) {
    const d = analysis.details || {};
  const reasoning = (d.reasoning || []).filter(r => typeof r === 'string' && !/failed|error/i.test(r));
    const lastClaim = d.lastClaim;
    const lastCommentAt = d.lastCommentAt || (d.lastClaim && d.lastClaim.created_at);
    const lastCommentStr = lastCommentAt ? new Date(lastCommentAt).toLocaleString() : 'N/A';
    const topReasons = reasoning.slice(0, 4);
    const phraseBlocks = [];
    const addPhrase = (label, comment) => {
      if (!comment || !comment.body) return;
      const raw = String(comment.body).trim();
      if (!raw) return;
      const snippet = raw.slice(0, 200).replace(/\s+/g, ' ');
      const more = raw.length > 200 ? '…' : '';
      const user = comment.user && comment.user.login ? `@${comment.user.login}` : '';
      phraseBlocks.push(`<div class="issuealert-inline-phrases"><strong>${label}${user ? ' ' + user : ''}:</strong> <em>${snippet}${more}</em></div>`);
    };
    if (d.lastImplementClaim) addPhrase('Implement claim', d.lastImplementClaim);
    if (d.lastReviewClaim) addPhrase('Review intent', d.lastReviewClaim);
    if (phraseBlocks.length === 0 && lastClaim) addPhrase('Recent phrase', lastClaim);
    return `
      <div class="issuealert-inline-wrap">
        <div class="issuealert-inline-header">
          <span class="issuealert-inline-status">${this.getStatusIcon(analysis.status)} ${this.getStatusText(analysis.status, analysis.confidence)}</span>
          <span class="issuealert-inline-conf">${Math.round(analysis.confidence)}%</span>
          <span class="issuealert-inline-updated">Last comment: ${lastCommentStr}</span>
        </div>
  ${topReasons.length ? `<ul class="issuealert-inline-reasons">${topReasons.map(r => `<li>${r}</li>`).join('')}</ul>` : '<div class="issuealert-inline-reasons"><small>Full reasoning will appear after a moment…</small></div>'}
        ${phraseBlocks.join('')}
      </div>
    `;
  }

  /**
   * Setup tooltip hover events
   */
  setupTooltipEvents(indicator, tooltip, row, analysis) {
    let tooltipTimeout;
    let enriched = false;
    
  indicator.addEventListener('mouseenter', () => {
      clearTimeout(tooltipTimeout);
      tooltip.style.opacity = '1';
      tooltip.style.pointerEvents = 'all';
      // Prevent GitHub hovercards under our tooltip
  const rowEl = indicator.closest('[role="row"], .js-issue-row, .Box-row, li, article, section');
      if (rowEl) rowEl.classList.add('issuealert-suppress-hovercards');
      document.body.classList.add('issuealert-tooltip-open');
      // Enrich on first hover if we only have quick analysis (no reasoning)
      if (!enriched && (!analysis.details || !analysis.details.reasoning || analysis.details.reasoning.length === 0)) {
        enriched = true;
        // Fetch full analysis in the background and update the tooltip content
        (async () => {
          try {
            const pathParts = window.location.pathname.split('/');
            const owner = pathParts[1];
            const repo = pathParts[2];
      const titleLink = row.querySelector('a[href*="/issues/"]:not([href*="/pull/"]):not([href$="/issues"]):not([href*="/issues/new"])') || this.findIssueAnchors().find(a => row.contains(a));
      const href = titleLink ? titleLink.getAttribute('href') : '';
      const match = href && href.match(/\/issues\/(\d+)(?:$|[?#\/])/);
            const issueNumber = match ? parseInt(match[1]) : null;
            if (!issueNumber) return;
            const resp = await this.sendMessage({ type: 'ANALYZE_ISSUE', data: { owner, repo, issueNumber } });
            const full = (resp && resp.success && resp.data) ? resp.data : (resp && resp.fallback ? resp.fallback : null);
            if (full) {
              const fresh = this.createTooltip(full);
              tooltip.innerHTML = fresh.innerHTML;
            }
          } catch {}
        })();
      }
    });
    
  indicator.addEventListener('mouseleave', () => {
      tooltipTimeout = setTimeout(() => {
        tooltip.style.opacity = '0';
        tooltip.style.pointerEvents = 'none';
    const rowEl = indicator.closest('[role="row"], .js-issue-row, .Box-row, li, article, section');
    if (rowEl) rowEl.classList.remove('issuealert-suppress-hovercards');
    document.body.classList.remove('issuealert-tooltip-open');
      }, 200);
    });
  }

  // Remove any existing indicators for a specific issue number
  removeIndicatorsForIssue(issueNumber) {
    try {
      const indicators = document.querySelectorAll('.issuealert-indicator');
      indicators.forEach(ind => {
        const container = ind.closest('[role="row"], .js-issue-row, .Box-row, li, article, section, div');
        if (!container) return;
        const a = (container.querySelector('a[href*="/issues/"]:not([href*="/pull/"]):not([href$="/issues"]):not([href*="/issues/new"])') || this.findIssueAnchors().find(x => container.contains(x)));
        if (!a) return;
        const href = a.getAttribute('href') || '';
        const m = href.match(/\/issues\/(\d+)(?:$|[?#\/])/);
        if (m && parseInt(m[1]) === parseInt(issueNumber)) {
          ind.remove();
        }
      });
    } catch {}
  }

  /**
   * Get status icon based on analysis result
   */
  getStatusIcon(status) {
    switch (status) {
      case 'available': return '🟢';
      case 'maybe-taken': return '🟡';
      case 'taken': return '🔴';
      default: return '⚪';
    }
  }

  /**
   * Get human-readable status text
   */
  getStatusText(status, confidence) {
    switch (status) {
      case 'available':
        return 'Available';
      case 'maybe-taken':
        return 'Maybe Taken';
      case 'taken':
        return 'Likely Taken';
      default:
        return 'Unknown';
    }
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

  /**
   * Load settings from background
   */
  async loadSettings() {
    try {
      const response = await this.sendMessage({ type: 'GET_SETTINGS' });
      if (response.success) {
        this.settings = response.data;
      }
    } catch (error) {
      console.error('Failed to load settings:', error);
      // Use default settings
      this.settings = {
        showConfidenceScore: true,
        sensitivity: 'balanced'
      };
    }
  }

  /**
   * Wait for element to appear in DOM
   */
  waitForElement(selector, timeout = 10000) {
    return new Promise((resolve) => {
      const element = document.querySelector(selector);
      if (element) {
        resolve(element);
        return;
      }
      
      const observer = new MutationObserver((mutations, obs) => {
        const element = document.querySelector(selector);
        if (element) {
          obs.disconnect();
          resolve(element);
        }
      });
      
      observer.observe(document, {
        childList: true,
        subtree: true
      });
      
      // Timeout after specified time (non-throwing)
      setTimeout(() => {
        observer.disconnect();
        resolve(null);
      }, timeout);
    });
  }

  /**
   * Simple debounce helper
   */
  debounce(fn, wait = 200) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), wait);
    };
  }

  // Helper: check if element intersects viewport
  isElementInViewport(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    const r = el.getBoundingClientRect();
    return (
      r.bottom >= 0 &&
      r.right >= 0 &&
      r.top <= (window.innerHeight || document.documentElement.clientHeight) &&
      r.left <= (window.innerWidth || document.documentElement.clientWidth)
    );
  }

  // Helper: robustly find issue anchors anywhere on the page
  findIssueAnchors() {
    const anchors = Array.from(document.querySelectorAll('a[href*="/issues/"]'));
    const filtered = anchors.filter(a => {
      const href = a.getAttribute('href') || '';
      // Must include /issues/{number}
      if (!/\/issues\/(\d+)(?:$|[?#\/])/.test(href)) return false;
      // Exclude PRs, /issues root, and new issue links
      if (/\/pull\//.test(href)) return false;
      if (/\/issues(?:$|[?#\/])/.test(href) && !/\/issues\/(\d+)/.test(href)) return false;
      if (/\/issues\/new/.test(href)) return false;
      return true;
    });
    return filtered;
  }

  /**
   * Clean up existing IssueAlert elements
   */
  cleanup() {
    const elements = document.querySelectorAll('.issuealert-indicator, .issuealert-banner');
    elements.forEach(el => el.remove());
  }
}

// Initialize content script
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    new IssueAlertContent();
  });
} else {
  new IssueAlertContent();
}
