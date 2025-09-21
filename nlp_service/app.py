from flask import Flask, request, jsonify
from typing import List, Dict, Any, Optional
import re
from datetime import datetime, timezone
from math import ceil

try:
    from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer
    _sent = SentimentIntensityAnalyzer()
except Exception:
    _sent = None

try:
    import spacy  # optional, for token/NER if installed
    _nlp = None
    try:
        _nlp = spacy.load("en_core_web_sm")
    except Exception:
        _nlp = None
except Exception:
    _nlp = None

app = Flask(__name__)

# Intent and signal patterns
IMPLEMENT_PATTERNS = [
    re.compile(r"\b(i['’]?ll|let\s+me|assign\s+me|assign\s+to\s+me|can\s+i|i\s+want|i\s+would\s+like|i\s+plan\s+to)\b.*\b(take|handle|work|fix|implement|code|do)\b", re.I),
    re.compile(r"\bi\s+(am|i\'m|will\s+be)\s+(working\s+on|implementing|fixing|coding|handling)\b", re.I),
    re.compile(r"\btaking\s+(this|it|this\s+one|this\s+issue)\b", re.I),
    re.compile(r"\b(submit|sending?)\s+(a\s+)?pr\b|\bPR\s*(incoming|soon|shortly)\b", re.I),
]
REVIEW_PATTERNS = [
    re.compile(r"\b(i['’]?ll|can)\s+review\b", re.I),
    re.compile(r"\b(i['’]?ll)\s+test\b|\bQA\b", re.I),
    re.compile(r"\b(i\s+can\s+(verify|validate|QA))\b", re.I),
]
INVESTIGATE_PATTERNS = [
    re.compile(r"\b(i['’]?ll|let\s+me)\s+(look\s+into|investigate|explore|research|dig\s+into|triage)\b", re.I),
    re.compile(r"\bI'll\s+take\s+a\s+look\b", re.I),
]
RELINQUISH_PATTERNS = [
    re.compile(r"\bi\s+can'?t\s+continue\b", re.I),
    re.compile(r"\bno\s+longer\s+working\b", re.I),
    re.compile(r"\bi\s*won't\s*be\s*able\b", re.I),
    re.compile(r"\b(unassign|free\s+to\s+take|anyone\s+can\s+take)\b", re.I),
]
HEDGING_PATTERNS = [
    re.compile(r"\b(maybe|might|try\s+to|would\s+like\s+to|if\s+assigned|hopefully|aim\s+to)\b", re.I),
]
BLOCKED_PATTERNS = [
    re.compile(r"\bblocked\s+by\b|\bwaiting\s+for\b|\bneeds\s+(decision|reproduction|info)\b", re.I),
]
QUESTION_PATTERNS = [
    re.compile(r"\bhow\s+do\b|\bhow\s+to\b|\bcan\s+someone\b|\banyone\s+help\b", re.I)
]
PR_MENTION_PATTERNS = [
    re.compile(r"\bPR\s*#?\d+\b", re.I),
    re.compile(r"\bpull\s+request\b", re.I),
    re.compile(r"https?://github\.com/.+/(pull|compare)/\d+", re.I)
]
CODE_BLOCK_RE = re.compile(r"```[\s\S]*?```|\n\s{4,}\S", re.M)


def parse_dt(s: str) -> Optional[datetime]:
    try:
        return datetime.fromisoformat(s.replace('Z', '+00:00'))
    except Exception:
        return None


def analyze_thread(comments: List[Dict[str, Any]], title: str, body: str, events: Optional[List[Dict[str, Any]]] = None):
    score = 50
    reasons: List[str] = []

    # Title/body quick signals
    text = f"{title}\n{body}".lower() if title or body else ""
    if any(p.search(text) for p in IMPLEMENT_PATTERNS):
        score -= 12
        reasons.append("Title/body indicates self-assignment or intent to implement")
    if any(p.search(text) for p in QUESTION_PATTERNS):
        score += 4
        reasons.append("Title/body is question-oriented")

    # Sort comments desc by time; compute last activity
    def sort_key(c):
        return parse_dt(c.get('created_at') or '') or datetime(1970,1,1, tzinfo=timezone.utc)
    comments_sorted = sorted(comments or [], key=sort_key, reverse=True)

    last_comment_dt = parse_dt(comments_sorted[0].get('created_at')) if comments_sorted else None
    if last_comment_dt:
        days_since_last = (datetime.now(timezone.utc) - last_comment_dt).days
        if days_since_last >= 21:
            bump = min(20, ceil((days_since_last - 14) / 2))
            score += bump
            reasons.append(f"Quiet thread ({days_since_last}d since last comment)")

    # Intent detection in comments
    last_impl = None
    last_rev = None
    relinquish_seen = False
    for c in comments_sorted:
        b = (c.get('body') or '').lower()
        if any(p.search(b) for p in RELINQUISH_PATTERNS):
            relinquish_seen = True
            reasons.append("Relinquish intent detected")
            score += 20
            break  # supersedes earlier claims
        if any(p.search(b) for p in IMPLEMENT_PATTERNS) and not last_impl:
            last_impl = c
        if any(p.search(b) for p in REVIEW_PATTERNS) and not last_rev:
            last_rev = c

    def reactions_boost(cmt: Dict[str, Any]) -> int:
        rx = cmt.get('reactions') or {}
        up = rx.get('+1') or rx.get('thumbs_up') or 0
        heart = rx.get('heart') or 0
        return min(15, up * 2 + heart)

    def hedging_penalty(body_text: str) -> int:
        return 5 if any(p.search(body_text) for p in HEDGING_PATTERNS) else 0

    def code_block_bonus(body_text: str) -> int:
        return 6 if CODE_BLOCK_RE.search(body_text or '') else 0

    # Apply implement vs review signals
    if last_impl and not relinquish_seen:
        dt = parse_dt(last_impl.get('created_at') or '')
        days = (datetime.now(timezone.utc) - dt).days if dt else 0
        base = max(10, 48 - min(32, days * 2))
        hpen = hedging_penalty((last_impl.get('body') or ''))
        codeb = code_block_bonus((last_impl.get('body') or ''))
        boost = reactions_boost(last_impl)
        score -= base + boost + hpen
        if codeb:
            score -= codeb
        reasons.append(f"Recent implementation claim ({days}d ago)")
        if boost:
            reasons.append(f"Claim endorsed by reactions (-{boost})")
        if hpen:
            reasons.append("Hedging language weakens claim (-5)")
        if codeb:
            reasons.append("Code snippet present (-6)")
    elif last_rev and not relinquish_seen:
        dt = parse_dt(last_rev.get('created_at') or '')
        days = (datetime.now(timezone.utc) - dt).days if dt else 0
        score -= max(2, 10 - min(8, days))
        reasons.append(f"Recent review/test intent ({days}d ago)")

    # Sentiment cues (recent window)
    if _sent and comments_sorted:
        window = comments_sorted[:5]
        compounds = []
        for c in window:
            body_text = c.get('body') or ''
            if not body_text.strip():
                continue
            compounds.append(_sent.polarity_scores(body_text)["compound"])
            # Negative sentiment near a relinquish/struggle may correlate with availability
        if compounds:
            avg = sum(compounds) / len(compounds)
            if avg <= -0.5:
                score += 6
                reasons.append("Recent frustration/negative sentiment (+6)")
            elif avg >= 0.6:
                score -= 4
                reasons.append("Positive momentum in thread (-4)")

    # PR mentions in comments -> reduce availability
    mentioned_pr = False
    for c in comments_sorted[:10]:
        body_text = c.get('body') or ''
        if any(p.search(body_text) for p in PR_MENTION_PATTERNS):
            score -= 12
            reasons.append("PR mentioned in discussion")
            mentioned_pr = True
            break

    # Events: assigned/unassigned, PR/commit cross-refs
    for ev in (events or [])[:25]:
        t = (ev.get('event') or '').lower()
        when = parse_dt(ev.get('created_at') or '')
        days_ago = (datetime.now(timezone.utc) - when).days if when else None
        def within(d):
            return days_ago is None or days_ago <= d
        if t == 'assigned' and within(21):
            score -= 24
            reasons.append("Assigned recently")
        elif t == 'unassigned' and within(21):
            score += 12
            reasons.append("Unassigned recently")
        elif t == 'cross-referenced':
            src = ev.get('source') or {}
            if src.get('issue') and src['issue'].get('pull_request'):
                score -= 24
                reasons.append("Cross-referenced by PR")
            elif src.get('commit'):
                score -= 12
                reasons.append("Cross-referenced by commit")

    clamped = max(0, min(100, score))
    if clamped >= 66:
        status = 'available'
        confidence = clamped
    elif clamped >= 40:
        status = 'maybe-taken'
        confidence = 100 - abs(53 - clamped)
    else:
        status = 'taken'
        confidence = 100 - clamped

    return {
        'status': status,
        'confidence': int(confidence),
        'reasoning': reasons
    }


@app.post('/analyze')
def analyze():
    data = request.get_json(force=True)
    comments = data.get('comments') or []
    title = data.get('title') or ''
    body = data.get('body') or ''
    events = data.get('events') or []
    result = analyze_thread(comments, title, body, events)
    return jsonify(result)


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5123)
