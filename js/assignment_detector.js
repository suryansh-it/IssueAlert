/**
 * IssueAlert Assignment Detector
 * Analyzes GitHub issue state to determine availability status
 */

class AssignmentDetector {
  constructor(settings = {}) {
    this.settings = {
      staleThreshold: settings.staleThreshold || 30, // days
      sensitivity: settings.sensitivity || 'balanced',
      customKeywords: settings.customKeywords || [],
      ignoreMaintainers: settings.ignoreMaintainers || false,
      ...settings
    };

    // Intent patterns for disambiguation
    this.intentPatterns = {
      implement: [
        /\bI['’]?ll\s+(take|work\s+on|handle|implement|fix|code|do)\b.*\b(this|it)\b/i,
        /\bI\s+(am|I'm|will\s*be)\s+(working\s+on|implementing|fixing|coding|handling)\b.*\b(this|it)\b/i,
        /\bassign(ed)?\s+(it|this)\s+to\s+me\b/i,
        /\btaking\s+(this|it|this\s+one|this\s+issue)\b/i,
        /\bI'll\s+fix\b.*\b(this|it)\b/i,
        /\b(send(ing)?|submit(ting)?)\s+(a\s+)?PR\b/i,
        /\b(PR|pull\s+request)\s+(incoming|soon|shortly)\b/i,
        /\bstart(ing)?\s+(on\s+)?(this|it)\b/i,
        /\blet\s+me\s+(take|handle|fix|implement|work\s+on)\b/i,
        /\bcan\s+I\s+(take|work\s+on|handle)\s+(this|it)\b/i,
        /\bI\s+(want|would\s+like|plan)\s+to\s+(take|work\s+on|implement|fix)\b/i,
        /\bassign\s+me\b/i,
        /\bdibs\b|\bmine\b/i
      ],
      review: [
        /\bI['’]?ll\s+review(\s+this)?\b/i,
        /\bhappy\s+to\s+review\b/i,
        /\bcan\s+(help\s+)?review\b/i,
        /\bI['’]?ll\s+test(\s+this)?\b/i,
        /\bQA\s+(this|it)\b/i,
        /\bI['’]?ll\s+do\s+(a\s+)?review\b/i,
        /\bI\s+can\s+(verify|validate|QA)\b/i
      ],
      investigate: [
        /\bI['’]?ll\s+(look\s+into|take\s+a\s+look|investigate|explore|research|dig\s+into|triage)\b\s*(this|it)?/i,
        /\bcurious\s+to\s+try\b/i,
        /\bchecking\s+(this|it)\s+out\b/i,
        /\bI'll\s+take\s+a\s+look\b/i,
        /\bspike|prototype\b/i
      ],
      defer: [
        /\bafter\s+approval\b/i,
        /\bonce\s+(we|you)\s+decide\b/i,
        /\bif\s+accepted\s+I['’]?ll\s+(take|implement)\b/i,
        /\bwhen\s+approved\b/i
      ]
    };

  this.falsePositivePatterns = [
      /\bif\s+someone\b/i,
      /\banyone\s+want\b/i,
      /\bhelp\s+needed\b/i,
      /\blooking\s+for\b/i,
      /\bquestion\b/i,
      /\bhow\s+to\b/i,
      /\bcan\s+someone\b/i,
      /\bany\s+volunteers\b/i,
      /\bwho\s+can\s+take\b/i,
      /\bis\s+anyone\s+working\s+on\b/i
    ];
  }

  analyzeIssue(issueData) {
    // Scoring model: availability score (higher => more likely available)
    let score = 50;
    const details = {
      assignedUser: null,
      lastClaim: null,
      linkedPR: null,
      userActivity: issueData.userActivity || null,
      reasoning: [],
      lastCommentAt: null
    };

  try {
      const labels = (issueData.labels || []).map(l => (typeof l === 'string' ? l : (l.name || '')).toLowerCase());
      const hasHelpfulLabel = labels.some(l => ['help wanted', 'good first issue', 'good-first-issue', 'hacktoberfest', 'beginner', 'first-timers-only'].includes(l));
      const hasInProgressLabel = labels.some(l => ['in progress', 'wip', 'working', 'claimed', 'assigned'].includes(l));

      // Official assignment
      if (issueData.assignee) {
        details.assignedUser = issueData.assignee.login;
        score -= 60;
        details.reasoning.push('Official assignee present');
      }

      // Linked PR (from issue payload); API layer may also add detailed PRs in details.linkedPRs
      if (issueData.pull_request) {
        details.linkedPR = issueData.pull_request;
        score -= 45;
        details.reasoning.push('Linked PR on issue');
      }

      // Labels
      if (hasHelpfulLabel) {
        score += 10;
        details.reasoning.push('Help wanted / beginner-friendly label');
      }
      if (hasInProgressLabel) {
        score -= 35;
        details.reasoning.push('In-progress label');
      }

      // Comments (claim detection with intent disambiguation and recency)
      const commentAnalysis = this.analyzeComments(issueData.comments || []);
      if (commentAnalysis.lastCommentAt) {
        details.lastCommentAt = commentAnalysis.lastCommentAt;
      }
      const lastImplementClaim = commentAnalysis.lastImplementClaim;
      const lastAnyClaim = commentAnalysis.lastClaim;
      if (commentAnalysis.lastCommentAt) {
        const daysSinceLastComment = this.daysBetween(new Date(commentAnalysis.lastCommentAt), new Date());
        if (daysSinceLastComment >= 21) {
          score += Math.min(20, Math.floor((daysSinceLastComment - 14) / 2));
          details.reasoning.push(`Quiet thread (${daysSinceLastComment}d since last comment)`);
        }
      }
      const maintainerRoles = ['OWNER', 'MEMBER', 'COLLABORATOR'];
      const lastImplByMaintainer = lastImplementClaim && maintainerRoles.includes((lastImplementClaim.author_association || '').toUpperCase());
      if (lastImplementClaim && !(this.settings.ignoreMaintainers && lastImplByMaintainer)) {
        const days = this.daysBetween(new Date(lastImplementClaim.created_at), new Date());
        details.lastClaim = { ...lastImplementClaim, intent: 'implement' };
        const base = lastImplementClaim._strength === 'strong' ? 55 : 40;
        const claimImpact = Math.max(10, base - Math.min(30, days * 2));
        score -= claimImpact;
        details.reasoning.push(`Recent implementation claim (${days}d ago)`);
      } else if (lastAnyClaim) {
        // Non-implementation claims (review/investigate) reduce availability less, or even increase slightly
        const days = this.daysBetween(new Date(lastAnyClaim.created_at), new Date());
        const intent = lastAnyClaim._intent || 'other';
        details.lastClaim = lastAnyClaim;
        if (intent === 'review') {
          score += 5; // reviewers present but not implementing
          details.reasoning.push(`Latest intent is review (${days}d ago)`);
        } else if (intent === 'investigate') {
          score -= 5; // someone is investigating
          details.reasoning.push(`Latest intent is investigation (${days}d ago)`);
        }
      }

      // Timeline events (assigned/unassigned/XRef incl. commits, if present)
      const events = issueData.events || [];
      if (Array.isArray(events) && events.length > 0) {
        const recentWindow = 14; // days
        for (const ev of events) {
          const evDate = ev.created_at ? new Date(ev.created_at) : null;
          const daysAgo = evDate ? this.daysBetween(evDate, new Date()) : null;
          const type = (ev.event || '').toLowerCase();
          if (type === 'assigned' && (daysAgo === null || daysAgo <= recentWindow)) {
            score -= 30;
            details.reasoning.push('Recently assigned');
          }
          if (type === 'unassigned' && (daysAgo === null || daysAgo <= recentWindow)) {
            score += 15;
            details.reasoning.push('Recently unassigned');
          }
          if (type === 'cross-referenced' && ev.source) {
            if (ev.source.issue && ev.source.issue.pull_request) {
              score -= 30;
              details.reasoning.push('Cross-referenced by PR');
            } else if (ev.source.commit) {
              // Commit reference indicates someone pushed related work; smaller penalty
              const commitRefNote = daysAgo !== null ? ` (${daysAgo}d ago)` : '';
              score -= 15;
              details.reasoning.push(`Cross-referenced by commit${commitRefNote}`);
            }
          }
          if (type === 'labeled' && ev.label && ev.label.name) {
            const name = ev.label.name.toLowerCase();
            if (['wip', 'in progress', 'assigned', 'claimed'].includes(name)) {
              score -= 25;
              details.reasoning.push(`Label applied: ${name}`);
            }
            if (['help wanted', 'good first issue', 'good-first-issue'].includes(name)) {
              score += 10;
              details.reasoning.push(`Label applied: ${name}`);
            }
          }
        }
      }

      // Staleness by updated_at
      if (issueData.updated_at) {
        const daysSinceUpdate = this.daysBetween(new Date(issueData.updated_at), new Date());
        if (daysSinceUpdate > this.settings.staleThreshold) {
          score += Math.min(20, Math.floor((daysSinceUpdate - this.settings.staleThreshold) / 3));
          details.reasoning.push(`Stale issue (${daysSinceUpdate}d since update)`);
        }
      }

      // User activity: if claimer is recently active in repo, slightly reduce availability
      if (details.lastClaim && issueData.userActivity && issueData.userActivity.isActive) {
        score -= 10;
        details.reasoning.push('Claimer active in repo recently');
      }

  // Lightweight NLP on title/body to detect self-assign phrasing
      const text = `${issueData.title || ''}\n${issueData.body || ''}`.toLowerCase();
      const selfAssignPhrases = [
        /\bassign\s+to\s+me\b/,
        /\bassign\s+me\b/,
        /\bI'?ll\s+take\b/,
        /\bI'?m\s+working\s+on\b/,
        /\btaking\s+this\b/
      ];
      if (selfAssignPhrases.some(re => re.test(text))) {
        score -= 20;
        details.reasoning.push('Title/body indicates self-assignment');
      }

      // Reactions weighting on the latest claim (thumbs-up boosts certainty it's taken)
      if (details.lastClaim && details.lastClaim.reactions) {
        const up = details.lastClaim.reactions['+1'] || details.lastClaim.reactions['thumbs_up'] || 0;
        const heart = details.lastClaim.reactions['heart'] || 0;
        const boost = Math.min(15, (up * 2) + heart);
        if (boost > 0) {
          score -= boost;
          details.reasoning.push(`Claim endorsed by reactions (-${boost})`);
        }
      }

      // PR state refinement if background filled details.linkedPRs
      const prs = (issueData.linkedPRs || issueData.details?.linkedPRs || []);
      if (Array.isArray(prs) && prs.length > 0) {
        let penalized = false;
        for (const pr of prs) {
          if (pr.merged_at) {
            score -= 40; penalized = true; details.reasoning.push('PR merged'); break;
          }
          if (pr.state === 'open') {
            if (pr.draft) { score -= 15; details.reasoning.push('Draft PR open'); penalized = true; }
            else { score -= 30; details.reasoning.push('PR open'); penalized = true; }
          }
        }
        if (!penalized && prs.some(p => p.state === 'closed')) {
          details.reasoning.push('Closed PR referenced');
        }
      }

      // Map score -> status & confidence
      const clamped = Math.max(0, Math.min(100, score));
      let status;
      if (clamped >= 66) status = 'available';
      else if (clamped >= 40) status = 'maybe-taken';
      else status = 'taken';

      let confidence = status === 'available' ? clamped : (100 - clamped);
      confidence = this.adjustConfidenceForSensitivity(confidence, status);

      return { status, confidence, details };
    } catch (error) {
      console.error('Error analyzing issue:', error);
      return { status: 'available', confidence: 50, details: { ...details, reasoning: [...(details.reasoning || []), 'Analysis error - defaulting to available'] } };
    }
  }

  /**
   * Analyze comments for assignment patterns
   */
  analyzeComments(comments) {
    const claims = [];
    let lastCommentAt = null;
  const candidateCounts = new Map();
    
    for (const comment of comments) {
      if (comment.created_at) {
        if (!lastCommentAt || new Date(comment.created_at) > new Date(lastCommentAt)) {
          lastCommentAt = comment.created_at;
        }
      }
      const claimResult = this.analyzeComment(comment);
      if (claimResult.isClaim) {
        claims.push({
          ...claimResult,
          comment: comment
        });
      } else if (Array.isArray(claimResult.candidates) && claimResult.candidates.length) {
        for (const c of claimResult.candidates) {
          const key = this.normalizePhrase(c);
          if (!key) continue;
          candidateCounts.set(key, (candidateCounts.get(key) || 0) + 1);
        }
      }
    }

    // Sort by creation date, newest first
    claims.sort((a, b) => new Date(b.comment.created_at) - new Date(a.comment.created_at));

  const lastImplement = claims.find(c => c._intent === 'implement');
  const lastReview = claims.find(c => c._intent === 'review');
  const lastAny = claims[0];

    // Prepare learnable candidates from frequency map
    const learnCandidates = Array.from(candidateCounts.entries())
      .filter(([p, n]) => n >= 2) // at least seen twice within a thread
      .map(([phrase, count]) => ({ phrase, count }));

    return {
      hasClaim: claims.length > 0,
      claims: claims,
      lastCommentAt,
  lastImplementClaim: lastImplement ? lastImplement.comment : null,
  lastReviewClaim: lastReview ? lastReview.comment : null,
      lastClaim: lastAny ? { ...lastAny.comment, _intent: lastAny._intent } : null,
      learnCandidates
    };
  }

  /**
   * Analyze individual comment for assignment patterns
   */
  analyzeComment(comment) {
    const body = (comment.body || '').toLowerCase();
    
    // Check for false positives first
    for (const pattern of this.falsePositivePatterns) {
      if (pattern.test(body)) {
        return { isClaim: false, pattern: 'false-positive' };
      }
    }

    // Intent classification
    const matchIntent = (group, strength) => ({ isClaim: true, _intent: group, _strength: strength });
    for (const re of this.intentPatterns.implement) {
      const m = body.match(re);
      if (m) return { ...matchIntent('implement', /assign\s+to\s+me|send(ing)?\s+pr|submit(ting)?\s+pr|implement|fix/.test(body) ? 'strong' : 'weak'), pattern: re.source, match: m[0] };
    }
    for (const re of this.intentPatterns.review) {
      const m = body.match(re);
      if (m) return { ...matchIntent('review', 'weak'), pattern: re.source, match: m[0] };
    }
    for (const re of this.intentPatterns.investigate) {
      const m = body.match(re);
      if (m) return { ...matchIntent('investigate', 'weak'), pattern: re.source, match: m[0] };
    }
    for (const re of this.intentPatterns.defer) {
      const m = body.match(re);
      if (m) return { ...matchIntent('defer', 'weak'), pattern: re.source, match: m[0] };
    }

    // Check custom keywords
    for (const keyword of this.settings.customKeywords) {
      if (body.includes(String(keyword).toLowerCase())) {
        return { isClaim: true, _intent: 'implement', _strength: 'weak', pattern: 'custom-keyword', match: keyword };
      }
    }

    // Learning: extract candidate phrases around first-person + action verbs if not matched above
    const candidates = this.extractCandidatePhrases(body);
    if (candidates.length) {
      return { isClaim: false, candidates };
    }

    return { isClaim: false };
  }

  /**
   * Adjust confidence based on sensitivity settings
   */
  adjustConfidenceForSensitivity(confidence, status) {
    const factor = {
      'conservative': status === 'taken' ? 0.8 : 1.2,
      'balanced': 1.0,
      'aggressive': status === 'taken' ? 1.2 : 0.8
    };

    const adjusted = confidence * factor[this.settings.sensitivity];
    return Math.max(5, Math.min(95, adjusted));
  }

  /**
   * Calculate days between dates
   */
  daysBetween(date1, date2) {
    const diffTime = Math.abs(date2 - date1);
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  }

  /**
   * Extract candidate phrases for learning when first-person + action verbs appear
   */
  extractCandidatePhrases(body) {
    try {
      const phrases = [];
      if (!/\b(i\b|i'm|i\s+am|i['’]?ll|let\s+me|assign\s+me|can\s+i|i\s+want|i\s+would\s+like)\b/i.test(body)) return phrases;
      // Find short spans around verbs
      const span = body
        .replace(/[`*_>#]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const verbWindows = [
        /(i['’]?ll\s+(?:take|work\s+on|handle|fix|implement)[^.!?]{0,40})/i,
        /(i\s+(?:want|would\s+like|plan)\s+to\s+(?:take|work\s+on|fix|implement)[^.!?]{0,40})/i,
        /(assign\s+(?:it|this)\s+to\s+me[^.!?]{0,20})/i,
        /(can\s+i\s+(?:take|work\s+on|handle)[^.!?]{0,30})/i,
        /(let\s+me\s+(?:take|work\s+on|fix|implement)[^.!?]{0,30})/i
      ];
      for (const re of verbWindows) {
        const m = span.match(re);
        if (m && m[1]) {
          const norm = this.normalizePhrase(m[1]);
          if (norm) phrases.push(norm);
        }
      }
      return Array.from(new Set(phrases)).slice(0, 3);
    } catch { return []; }
  }

  normalizePhrase(s) {
    if (!s) return '';
    const cleaned = String(s)
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[^a-z0-9\s#:+/_-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const words = cleaned.split(' ');
    if (words.length < 2 || words.length > 8) return '';
    // Disallow obvious non-claims
    if (/\b(can\s+someone|anyone|who\s+can|help\s+needed)\b/.test(cleaned)) return '';
    return cleaned;
  }

  /**
   * Update detector settings
   */
  updateSettings(newSettings) {
    this.settings = { ...this.settings, ...newSettings };
  }
}
// Export for use in other scripts
if (typeof module !== 'undefined' && module.exports) {
  module.exports = AssignmentDetector;
} else if (typeof window !== 'undefined') {
  window.AssignmentDetector = AssignmentDetector;
}
