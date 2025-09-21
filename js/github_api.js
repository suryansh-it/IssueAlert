/**
 * IssueAlert GitHub API Client
 * Handles API calls to GitHub REST API
 */

class GitHubAPI {
  constructor() {
    this.baseURL = 'https://api.github.com';
    this.cache = new Map();
    this.rateLimitInfo = {
      remaining: 60,
      reset: Date.now() + 3600000 // 1 hour from now
    };
  this.token = null; // Optional personal access token
  }

  /**
   * Get issue events (assigned, unassigned, cross-referenced, etc.)
   */
  async getIssueEvents(owner, repo, issueNumber) {
    const cacheKey = `${owner}/${repo}/issues/${issueNumber}/events`;
    const cached = this.getCachedData(cacheKey, 10 * 60 * 1000);
    if (cached) return cached;

    if (this.isRateLimited()) {
      return [];
    }

    try {
      const events = await this.makeRequest(`/repos/${owner}/${repo}/issues/${issueNumber}/events`);
      this.setCachedData(cacheKey, events || []);
      return events || [];
    } catch (error) {
      console.error('Failed to fetch issue events:', error);
      return [];
    }
  }

  /**
   * Make authenticated API request
   */
  async makeRequest(endpoint, options = {}) {
    const url = `${this.baseURL}${endpoint}`;
    const headers = {
  'Accept': 'application/vnd.github+json,application/vnd.github.squirrel-girl-preview+json',
      ...options.headers
    };

    // Add auth if token available
    if (this.token) {
      headers['Authorization'] = `token ${this.token}`;
    }

    try {
      const response = await fetch(url, {
        ...options,
        headers
      });

      // Update rate limit info
      this.updateRateLimitInfo(response);

      if (!response.ok) {
        throw new Error(`GitHub API error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      return data;
    } catch (error) {
      console.error('GitHub API request failed:', error);
      throw error;
    }
  }

  /**
   * Get a pull request with detailed state (draft/merged)
   */
  async getPullRequest(owner, repo, number) {
    const cacheKey = `${owner}/${repo}/pulls/${number}`;
    const cached = this.getCachedData(cacheKey, 10 * 60 * 1000);
    if (cached) return cached;
    if (this.isRateLimited()) return null;
    try {
      const pr = await this.makeRequest(`/repos/${owner}/${repo}/pulls/${number}`);
      this.setCachedData(cacheKey, pr);
      return pr;
    } catch (e) {
      console.error('Failed to get PR details:', e);
      return null;
    }
  }

  /**
   * Update rate limit information from response headers
   */
  updateRateLimitInfo(response) {
    const remaining = response.headers.get('X-RateLimit-Remaining');
    const reset = response.headers.get('X-RateLimit-Reset');
    
    if (remaining) this.rateLimitInfo.remaining = parseInt(remaining);
    if (reset) this.rateLimitInfo.reset = parseInt(reset) * 1000; // Convert to milliseconds
  }

  /**
   * Check if we're rate limited
   */
  isRateLimited() {
  // Consider limited only when remaining is 0 (or negative) and before reset time
  return (this.rateLimitInfo.remaining <= 0) && (Date.now() < this.rateLimitInfo.reset);
  }

  /**
   * Get issue data including comments
   */
  async getIssueData(owner, repo, issueNumber) {
    const cacheKey = `${owner}/${repo}/issues/${issueNumber}`;
    
    // Check cache first (cache for 10 minutes)
    const cached = this.getCachedData(cacheKey, 10 * 60 * 1000);
    if (cached) {
      return cached;
    }

    if (this.isRateLimited()) {
      const cachedLimited = this.getCachedData(cacheKey, 24 * 60 * 60 * 1000);
      if (cachedLimited) return cachedLimited;
      // Provide a minimal stub rather than throwing to avoid cascading failures
      return { number: issueNumber, title: '', body: '', comments: [], labels: [], updated_at: null };
    }

    try {
      // Get issue data
      const issue = await this.makeRequest(`/repos/${owner}/${repo}/issues/${issueNumber}`);
      
  // Get comments (include author_association)
  const comments = await this.makeRequest(`/repos/${owner}/${repo}/issues/${issueNumber}/comments`);
      
      const result = {
        ...issue,
        comments: comments
      };

      // Cache the result
      this.setCachedData(cacheKey, result);
      
      return result;
    } catch (error) {
      console.error('Failed to fetch issue data:', error);
      throw error;
    }
  }

  /**
   * Get multiple issues for bulk analysis
   */
  async getIssues(owner, repo, options = {}) {
    const params = new URLSearchParams({
      state: 'open',
      per_page: '30',
      sort: 'updated',
      direction: 'desc',
      ...options
    });

    const cacheKey = `${owner}/${repo}/issues?${params.toString()}`;
    const cached = this.getCachedData(cacheKey, 5 * 60 * 1000); // Cache for 5 minutes
    if (cached) return cached;

    if (this.isRateLimited()) {
      const cached = this.getCachedData(cacheKey, 30 * 60 * 1000);
      if (cached) return cached;
      return [];
    }

    try {
      const issues = await this.makeRequest(`/repos/${owner}/${repo}/issues?${params}`);
      this.setCachedData(cacheKey, issues);
      return issues;
    } catch (error) {
      console.error('Failed to fetch issues:', error);
      throw error;
    }
  }

  /**
   * Get user activity in repository
   */
  async getUserActivity(owner, repo, username) {
    const cacheKey = `${owner}/${repo}/users/${username}/activity`;
    const cached = this.getCachedData(cacheKey, 30 * 60 * 1000); // Cache for 30 minutes
    if (cached) return cached;

    if (this.isRateLimited()) {
      return { commits: [], lastActivity: null };
    }

    try {
      // Get recent commits by user
      const commits = await this.makeRequest(`/repos/${owner}/${repo}/commits?author=${username}&per_page=10`);
      
      const activity = {
        commits: commits,
        lastActivity: commits.length > 0 ? commits[0].commit.author.date : null,
        isActive: commits.some(commit => {
          const commitDate = new Date(commit.commit.author.date);
          const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
          return commitDate > weekAgo;
        })
      };

      this.setCachedData(cacheKey, activity);
      return activity;
    } catch (error) {
      console.error('Failed to fetch user activity:', error);
      return { commits: [], lastActivity: null, isActive: false };
    }
  }

  /**
   * Search for linked PRs for an issue
   */
  async findLinkedPRs(owner, repo, issueNumber) {
    const cacheKey = `${owner}/${repo}/issues/${issueNumber}/prs`;
    const cached = this.getCachedData(cacheKey, 15 * 60 * 1000);
    if (cached) return cached;

    if (this.isRateLimited()) {
      return [];
    }

    try {
      // Search for PRs that mention this issue in title/body
      const query = `repo:${owner}/${repo} type:pr in:title,body ${issueNumber}`;
      const searchResult = await this.makeRequest(`/search/issues?q=${encodeURIComponent(query)}`);

      const linkedItems = searchResult.items.filter(pr => {
        const body = (pr.body || '').toLowerCase();
        const title = (pr.title || '').toLowerCase();
        return [
          `#${issueNumber}`,
          `fixes #${issueNumber}`,
          `closes #${issueNumber}`,
          `resolves #${issueNumber}`
        ].some(token => body.includes(token) || title.includes(token));
      });

      // Fetch PR detail for state/draft/merged
      const prs = [];
      for (const it of linkedItems) {
        const number = it.number;
        const pr = await this.getPullRequest(owner, repo, number);
        if (pr) prs.push(pr);
      }

      this.setCachedData(cacheKey, prs);
      return prs;
    } catch (error) {
      console.error('Failed to find linked PRs:', error);
      return [];
    }
  }

  /**
   * Set an auth token to increase rate limits
   */
  setToken(token) {
    this.token = token;
  }

  /**
   * Cache management
   */
  getCachedData(key, maxAge) {
    const cached = this.cache.get(key);
    if (cached && (Date.now() - cached.timestamp) < maxAge) {
      return cached.data;
    }
    return null;
  }

  setCachedData(key, data) {
    this.cache.set(key, {
      data: data,
      timestamp: Date.now()
    });

    // Clean old cache entries (keep last 100)
    if (this.cache.size > 100) {
      const oldest = Array.from(this.cache.keys()).slice(0, 50);
      oldest.forEach(key => this.cache.delete(key));
    }
  }

  /**
   * Clear all cached data
   */
  clearCache() {
    this.cache.clear();
  }

  /**
   * Get rate limit status
   */
  getRateLimitStatus() {
    return {
      remaining: this.rateLimitInfo.remaining,
      resetTime: new Date(this.rateLimitInfo.reset),
      isLimited: this.isRateLimited()
    };
  }
}

// Export for use in other scripts
if (typeof module !== 'undefined' && module.exports) {
  module.exports = GitHubAPI;
} else if (typeof window !== 'undefined') {
  window.GitHubAPI = GitHubAPI;
}
