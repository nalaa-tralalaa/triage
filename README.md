# Triage

A Rovo agent that triages Jira work with full Teamwork Graph context, built for Atlassian Codegeist 2026 (Apps for Software Teams).

Triage reads every open Jira issue in a project, scores each one for ship risk, and hands you a ship briefing: a clear verdict (SHIP, SHIP WITH RISKS, or NO SHIP), the blockers that matter, who is overloaded, and what has no owner. Every score comes with plain-language reasons grounded in Jira data and Teamwork Graph context (people, teams, goals, linked work), never guesses.

## What it does

- **Ship briefing**: ask "Can we ship this sprint?" in Rovo Chat and get a prioritised briefing of every open issue scored by risk.
- **Score one work item**: ask "Why is ORB-12 risky?" for a deep dive on a single issue: risk score with reasons, people involved, and assignee load.
- **Apply triage**: after you approve a briefing, Triage posts the summary as a comment and sets priorities. It never changes anything without explicit approval.
- **Ship Briefing dashboard**: a Jira project page showing the latest briefing.
- **MCP tools**: the read-only triage actions are also exposed over MCP.

## How it works

Built on Atlassian Forge. The manifest defines a `rovo:agent`, reusable action modules, a `rovo:skill`, a `rovo:mcp` module, and a `jira:projectPage` dashboard. Forge functions read Jira work and Teamwork Graph context, score ship risk deterministically (see `src/scoring.js`), store the latest briefing, and return structured results to Rovo and the dashboard.

## Run it yourself

1. Install dependencies: `npm install`
2. Deploy with the Forge CLI: `forge deploy` then `forge install` on a Jira Cloud site with Rovo enabled.
3. Open Rovo Chat, choose the Triage agent, and ask "Can we ship this sprint?"

## License

MIT
