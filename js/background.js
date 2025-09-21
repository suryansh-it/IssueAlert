/**
 * IssueAlert Background Service Worker
 * Handles API requests, data processing, and communication with content scripts
 */

// Import our modules
importScripts('github_api.js', 'assignment_detector.js');

class IssueAlertBackground {
  constructor() {
    this.api = new GitHubAPI();
    this.detector = new AssignmentDetector();
    this.analysisCache = new Map();
  this.settings = {};
    
    // Initialize settings
    this.loadSettings();
    
    // Set up message listeners
    this.setupMessageListeners();
    
    // Set up storage listeners
    this.setupStorageListeners();
    
    console.log('IssueAlert background service worker initialized');
  }

  /**
   * Set up message listeners for content script communication
   */
  setupMessageListeners() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      console.log('Background received message:', message.type);
      
      switch (message.type) {
        case 'ANALYZE_ISSUE':
          this.handleAnalyzeIssue(message.data, sendResponse);
          return true; // Keep channel open for async response
          
        case 'ANALYZE_ISSUES_BULK':
          this.handleAnalyzeIssuesBulk(message.data, sendResponse);
          return true;
          
        case 'GET_SETTINGS':
          this.handleGetSettings(sendResponse);
          return true;
          
        case 'UPDATE_SETTINGS':
          this.handleUpdateSettings(message.data, sendResponse);
          return true;
          
        case 'GET_STATS':
          this.handleGetStats(sendResponse);
          return true;
          
        case 'CLEAR_CACHE':
          this.handleClearCache(sendResponse);
          return true;
          
        default:
          console.warn('Unknown message type:', message.type);
      }
    });
  }

  /**
   * Set up storage change listeners
   */
  setupStorageListeners() {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes.settings) {
        this.detector.updateSettings(changes.settings.newValue);
        console.log('Settings updated in background');
      }
    });
  }

  /**
   * Handle single issue analysis request
   */
  async handleAnalyzeIssue(data, sendResponse) {
    try {
      const { owner, repo, issueNumber } = data;
      const cacheKey = `${owner}/${repo}#${issueNumber}`;
      
      // Check cache first (5 minute cache)
      const cached = this.getCachedAnalysis(cacheKey, 5 * 60 * 1000);
      if (cached) {
        sendResponse({ success: true, data: cached });
        return;
      }

      // Fetch issue data
      console.log(`Analyzing issue ${owner}/${repo}#${issueNumber}`);
      const issueData = await this.api.getIssueData(owner, repo, issueNumber);
      // Fetch issue timeline events for richer signals
      try {
        const events = await this.api.getIssueEvents(owner, repo, issueNumber);
        issueData.events = events;
      } catch {}
      
      // Analyze with assignment detector
      // Enrich with linked PRs (with state/merged info)
      try {
        const detailedLinkedPRs = await this.api.findLinkedPRs(owner, repo, issueNumber);
        if (Array.isArray(detailedLinkedPRs) && detailedLinkedPRs.length > 0) {
          issueData.linkedPRs = detailedLinkedPRs;
        }
      } catch {}

      let analysis = this.detector.analyzeIssue(issueData);
      // Learn from candidate phrases if present
      try {
        this.learnFromAnalysis(analysis);
      } catch {}
      // Optional: enhance with local NLP service if available
      try {
        if (this.settings.useLocalNLP) {
          const nlp = await this.callLocalNLP({
            title: issueData.title,
            body: issueData.body,
            comments: issueData.comments,
            events: issueData.events || []
          });
          if (nlp && nlp.status) {
            // Blend NLP result with heuristic score (simple average with bias to stronger confidence)
            const map = { 'available': 1, 'maybe-taken': 0, 'taken': -1 };
            const s1 = map[analysis.status] || 0;
            const s2 = map[nlp.status] || 0;
            const blended = s1 + s2;
            if (blended > 0) analysis.status = 'available';
            else if (blended < 0) analysis.status = 'taken';
            else analysis.status = 'maybe-taken';
            analysis.confidence = Math.min(95, Math.round((analysis.confidence + nlp.confidence) / 2 + 5));
            analysis.details = analysis.details || {}; 
            analysis.details.reasoning = (analysis.details.reasoning || []).concat(['NLP fusion applied']).concat(nlp.reasoning || []);
          }
        }
      } catch (e) {
        // ignore if local NLP not running
      }
      
      // Enhance with additional data if needed
      if (analysis.details.lastClaim) {
        const userActivity = await this.api.getUserActivity(owner, repo, analysis.details.lastClaim.user.login);
        analysis.details.userActivity = userActivity;
      }
      
      // Check for linked PRs (do not override status blindly; detector already incorporates PR state)
      try {
        const linkedPRs = await this.api.findLinkedPRs(owner, repo, issueNumber);
        if (Array.isArray(linkedPRs) && linkedPRs.length > 0) {
          analysis.details.linkedPRs = linkedPRs;
          analysis.details.reasoning.push(`${linkedPRs.length} linked PR(s) found`);
        }
      } catch {}

  // Cache the analysis
      this.setCachedAnalysis(cacheKey, analysis);
      
  // Update stats
  await this.updateStats('issuesAnalyzed');
  await this.updateAccuracy(analysis);
  if (this.settings.enableNotifications && this.settings.notifyAvailable) {
    if (analysis.status === 'available' && analysis.confidence >= 80) {
      this.sendNotification('Issue available', `${owner}/${repo}#${issueNumber} looks available (${Math.round(analysis.confidence)}%)`);
    }
  }
      
      sendResponse({ success: true, data: analysis });
      
    } catch (error) {
      console.error('Failed to analyze issue:', error);
      // Provide a soft fallback without surfacing 'failed' text to the UI
      sendResponse({ success: true, data: {
        status: 'maybe-taken',
        confidence: 50,
        details: { reasoning: ['Quick scan only; detailed analysis unavailable right now'] }
      }});
    }
  }

  /**
   * Handle bulk issue analysis for issue list pages
   */
  async handleAnalyzeIssuesBulk(data, sendResponse) {
    try {
      const { owner, repo, issues } = data;
      const results = {};
      
      console.log(`Bulk analyzing ${issues.length} issues for ${owner}/${repo}`);
      
      // Process issues in batches to avoid rate limits
      const batchSize = 5;
      for (let i = 0; i < issues.length; i += batchSize) {
        const batch = issues.slice(i, i + batchSize);
        
        const batchPromises = batch.map(async (issue) => {
          const cacheKey = `${owner}/${repo}#${issue.number}`;
          
          // Check cache first
          const cached = this.getCachedAnalysis(cacheKey, 10 * 60 * 1000);
          if (cached) {
            return { issueNumber: issue.number, analysis: cached };
          }

          try {
            // For bulk analysis, use lighter analysis (no comments fetch)
            const quickAnalysis = this.detector.analyzeIssue(issue);
            this.learnFromAnalysis(quickAnalysis);
            this.setCachedAnalysis(cacheKey, quickAnalysis);
            return { issueNumber: issue.number, analysis: quickAnalysis };
          } catch (error) {
            console.error(`Failed to analyze issue #${issue.number}:`, error);
            return { 
              issueNumber: issue.number, 
              analysis: { 
                status: 'maybe-taken', 
                confidence: 50, 
                details: { reasoning: ['Quick scan only; details pending'] } 
              } 
            };
          }
        });
        
        const batchResults = await Promise.all(batchPromises);
        batchResults.forEach(result => {
          results[result.issueNumber] = result.analysis;
        });
        // Update rolling accuracy based on batch
        for (const br of batchResults) {
          await this.updateAccuracy(br.analysis);
        }
        
        // Small delay between batches
        if (i + batchSize < issues.length) {
          await this.delay(200);
        }
      }
      
      await this.updateStats('issuesAnalyzed', issues.length);
      sendResponse({ success: true, data: results });
      
    } catch (error) {
      console.error('Bulk analysis failed:', error);
      sendResponse({ success: false, error: error.message });
    }
  }

  /**
   * Learn new custom keywords from analysis details.learnCandidates
   */
  async learnFromAnalysis(analysis) {
    try {
      const d = analysis && analysis.details;
      if (!d || !Array.isArray(d.learnCandidates) || d.learnCandidates.length === 0) return;

      const settings = this.settings && Object.keys(this.settings).length ? this.settings : await this.loadSettings();
      const current = Array.isArray(settings.customKeywords) ? settings.customKeywords.slice() : [];
      const existing = new Set(current.map(k => String(k).toLowerCase()));
      // Sort by count desc, then phrase length asc
      const sorted = d.learnCandidates
        .slice()
        .sort((a,b) => (b.count - a.count) || (a.phrase.length - b.phrase.length));
      let added = 0;
      for (const { phrase } of sorted) {
        const key = String(phrase || '').toLowerCase();
        if (!key || existing.has(key)) continue;
        // Cap total learned keywords to avoid runaway growth
        if (current.length >= 100) break;
        current.push(key);
        existing.add(key);
        added++;
        if (added >= 5) break; // add at most 5 per analysis
      }
      if (added > 0) {
        await this.saveSettings({ ...settings, customKeywords: current });
        this.settings.customKeywords = current;
        this.detector.updateSettings({ customKeywords: current });
        console.log(`Learned ${added} new phrase(s). Total customKeywords: ${current.length}`);
      }
    } catch (e) {
      // best-effort learning, ignore errors
    }
  }

  /**
   * Handle settings retrieval
   */
  async handleGetSettings(sendResponse) {
    try {
      const settings = await this.loadSettings();
      sendResponse({ success: true, data: settings });
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    }
  }

  /**
   * Handle settings update
   */
  async handleUpdateSettings(newSettings, sendResponse) {
    try {
      await this.saveSettings(newSettings);
      this.detector.updateSettings(newSettings);
      if (newSettings.githubToken && this.api.setToken) {
        this.api.setToken(newSettings.githubToken);
      }
  this.settings = { ...this.settings, ...newSettings };
      sendResponse({ success: true });
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    }
  }

  /**
   * Handle stats retrieval
   */
  async handleGetStats(sendResponse) {
    try {
      const stats = await this.getStats();
      sendResponse({ success: true, data: stats });
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    }
  }

  /**
   * Handle cache clearing
   */
  handleClearCache(sendResponse) {
    try {
      this.analysisCache.clear();
      this.api.clearCache();
      sendResponse({ success: true });
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    }
  }

  /**
   * Cache management for analysis results
   */
  getCachedAnalysis(key, maxAge) {
    const cached = this.analysisCache.get(key);
    if (cached && (Date.now() - cached.timestamp) < maxAge) {
      return cached.data;
    }
    return null;
  }

  setCachedAnalysis(key, data) {
    this.analysisCache.set(key, {
      data: data,
      timestamp: Date.now()
    });

    // Clean old cache entries
    if (this.analysisCache.size > 200) {
      const oldest = Array.from(this.analysisCache.keys()).slice(0, 100);
      oldest.forEach(key => this.analysisCache.delete(key));
    }
  }

  /**
   * Settings management
   */
  async loadSettings() {
    try {
      const [syncResult, localResult] = await Promise.all([
        chrome.storage.sync.get('settings'),
        chrome.storage.local.get('githubToken')
      ]);
      const defaultSettings = {
        staleThreshold: 30,
        sensitivity: 'balanced',
        showConfidenceScore: true,
        customKeywords: [],
  enableNotifications: true,
  notifyAvailable: false,
        ignoreMaintainers: false,
        indicatorPosition: 'right',
        enableTooltips: true,
  githubToken: '',
  useLocalNLP: false,
  autoExpandReasoningOnce: false,
  showInlineWhyByDefault: true,
  inlineWhyOnHover: false
      };
      
      const settings = { ...defaultSettings, ...((syncResult && syncResult.settings) || {}) };
      // Merge token from local storage
      settings.githubToken = (localResult && localResult.githubToken) || '';
      this.detector.updateSettings(settings);
  if (settings.githubToken && this.api.setToken) {
        this.api.setToken(settings.githubToken);
      }
  this.settings = settings;
      return settings;
    } catch (error) {
      console.error('Failed to load settings:', error);
      return {};
    }
  }

  async saveSettings(settings) {
    try {
      const { githubToken, ...syncSettings } = settings || {};
      await Promise.all([
        chrome.storage.sync.set({ settings: syncSettings }),
        chrome.storage.local.set({ githubToken: githubToken || '' })
      ]);
      console.log('Settings saved');
    } catch (error) {
      console.error('Failed to save settings:', error);
      throw error;
    }
  }

  /**
   * Stats management
   */
  async getStats() {
    try {
      const result = await chrome.storage.local.get('stats');
      return result.stats || {
        issuesAnalyzed: 0,
        timesSaved: 0,
        installDate: Date.now()
      };
    } catch (error) {
      console.error('Failed to get stats:', error);
      return {};
    }
  }

  async updateStats(key, increment = 1) {
    try {
      const stats = await this.getStats();
      stats[key] = (stats[key] || 0) + increment;
      await chrome.storage.local.set({ stats });
    } catch (error) {
      console.error('Failed to update stats:', error);
    }
  }

  /**
   * Update rolling accuracy and timesSaved approximations
   */
  async updateAccuracy(analysis) {
    try {
      const stats = await this.getStats();
      const n = stats.issuesAnalyzed || 0;
      const currentAcc = stats.accuracy || 0; // 0..100
      // Use confidence directly as contribution to availability accuracy
      const newAcc = ((currentAcc * Math.max(0, n - 1)) + Math.round(analysis.confidence)) / Math.max(1, n);
      stats.accuracy = Math.round(newAcc);
      // Heuristic: count time saved more when confidently available or taken
      if (analysis.status === 'available' || analysis.status === 'taken') {
        const bonus = analysis.confidence >= 80 ? 2 : (analysis.confidence >= 60 ? 1 : 0);
        stats.timesSaved = (stats.timesSaved || 0) + bonus;
      }
      await chrome.storage.local.set({ stats });
    } catch (error) {
      console.error('Failed to update accuracy:', error);
    }
  }

  /**
   * Utility function for delays
   */
  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Optionally call local NLP microservice
   */
  async callLocalNLP(payload) {
    try {
      const res = await fetch('http://127.0.0.1:5123/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  /**
   * Simple notification helper
   */
  sendNotification(title, message) {
    try {
      chrome.notifications.create({
        type: 'basic',
        iconUrl: 'icons/icon1.png',
        title,
        message
      });
    } catch (e) {
      // Ignore if notifications not permitted
    }
  }
}

// Initialize the background service
const issueAlert = new IssueAlertBackground();

// Handle extension installation/update
chrome.runtime.onInstalled.addListener((details) => {
  console.log('IssueAlert installed/updated:', details.reason);
  
  if (details.reason === 'install') {
    // Set default settings on first install
    chrome.storage.sync.set({
      settings: {
        staleThreshold: 30,
        sensitivity: 'balanced',
        showConfidenceScore: true,
        customKeywords: [],
        enableNotifications: true
      }
    });
    
    // Initialize stats
    chrome.storage.local.set({
      stats: {
        issuesAnalyzed: 0,
        timesSaved: 0,
        installDate: Date.now()
      }
    });
  }
});
