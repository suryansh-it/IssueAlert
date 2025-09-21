# IssueAlert - GitHub Issue Availability Tracker

🛡️ **Stop clicking on taken issues!**

IssueAlert is a browser extension that shows GitHub issue availability before you click, helping open source contributors save time and avoid duplicate work.

## Features

- **Real-time Detection** - Automatically analyzes issue comments for assignment claims
- **Smart Confidence Scoring** - Uses NLP and pattern recognition to determine availability
- **Visual Indicators** - Traffic light system (🟢🟡🔴) shows status at a glance
- **Detailed Analysis** - Expandable panels show reasoning and assignment history
- **Customizable** - Adjust sensitivity, add custom keywords, configure display

## How It Works

1. **Install** the extension from Chrome Web Store
2. **Browse** GitHub issues as usual
3. **See availability** instantly with color-coded indicators
4. **Click confidently** knowing which issues are truly available

## Status Indicators

- 🟢 **Available** (95%+ confidence) - No recent assignment activity
- 🟡 **Maybe Taken** (50-95% confidence) - Unclear or old assignment claims
- 🔴 **Likely Taken** (<50% confidence) - Recent assignment activity detected

## Installation

### Chrome Web Store (Recommended)

_Coming soon..._

### Manual Installation

1. Download or clone this repository
2. Open Chrome and go to `chrome://extensions/`
3. Enable "Developer mode" (toggle in top right)
4. Click "Load unpacked" and select the extension folder
5. The extension is now active on GitHub pages!

## Usage

### Issues List

- Status indicators appear next to issue titles
- Hover for detailed tooltips with reasoning
- Quickly scan multiple issues to find available work

### Individual Issues

- Status banner appears at top of issue page
- Expandable details show assignment analysis
- Links to related PRs and user activity

### Settings

- Click extension icon for quick settings
- Visit options page for advanced configuration
- Customize keywords, sensitivity, and display preferences

## Privacy

- **No data collection** - All analysis happens locally in your browser
- **No personal data storage** - Only GitHub usernames for analysis
- **Optional telemetry** - Anonymous usage stats with user consent only

## Technical Details

- **Architecture**: Chrome Extension (Manifest V3)
- **APIs**: GitHub REST API for issue data
- **Analysis**: Regex patterns + NLP for comment parsing
- **Storage**: Chrome Extension Storage API for settings
- **Performance**: Cached results, rate limit handling

## Development

### File Structure
