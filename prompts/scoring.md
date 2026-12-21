# Triage scoring rules (reusable skill)

Score every open work item 0–100. Every point must have a reason. Higher means riskier to ship.

| Signal | Points | Note |
|---|---|---|
| Flagged as blocked | +30 | |
| Blocks other work items | +10 each, max +30 | |
| Blocked by other items | +10 | |
| No assignee | +15 | |
| Assignee carries 5+ open items | +15 | owner load from Teamwork Graph |
| No update in 7–13 days | +5 | |
| No update in 14+ days | +10 | |
| Overdue, or due within 3 days | +15 | |
| Linked to an active goal | +10 | from Teamwork Graph |

Buckets: score >= 60 ship-blocker; 40–59 at-risk; no assignee needs-owner; stale 14+ days stale; else ok.

Verdict for a project: 3+ ship-blockers = NO SHIP; 1+ blocker or 5+ at-risk = SHIP WITH RISKS; otherwise SHIP.

Risk gates (never act): never touch Done/Closed/Resolved items; never reassign without a clearly better owner; never change a priority the user pinned; apply changes only after explicit user approval.
