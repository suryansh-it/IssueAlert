# IssueAlert NLP Service (Optional)

This optional microservice performs advanced NLP over GitHub issue threads to improve green/yellow/red accuracy.

It exposes a simple HTTP API the extension can call locally. If the service is not running, the extension gracefully falls back to built-in JS heuristics.

## Features

- Intent disambiguation: implement vs review vs investigate vs relinquish.
- Temporal reasoning (recency, staleness, superseding claims, quiet-thread bonus).
- Reaction-weighted intent and hedging detection.
- PR mentions and commit cross-reference signals.
- Optional sentiment analysis (VADER) and optional spaCy tokenization/NER.

## Quick start

1. Create and activate a Python 3.10+ environment.
2. Install dependencies:

```
pip install -r requirements.txt
```

Optional: install a small spaCy model for better tokenization/NER (not required):

```
python -m spacy download en_core_web_sm
```

3. Run the service:

```
python app.py
```

The service listens on http://127.0.0.1:5123 by default.

## API

- POST /analyze
  - Body: JSON { "comments": [...], "title": "...", "body": "..." }
  - Optional: include "events": issue timeline events array to improve accuracy
  - Returns: { "status": "available|maybe-taken|taken", "confidence": 0-100, "reasoning": [ ... ] }

## Notes

- This service is optional. If not available, the extension still works with JS-only heuristics.
- No tokens or secrets are stored; all processing is local.
