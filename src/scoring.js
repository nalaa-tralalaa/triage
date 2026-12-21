// Triage scoring engine — deterministic, explainable, no LLM needed.
// Pure functions: every point has a reason string, so the agent can show its work.
// Mirrors the Nala Trader loop: read -> score -> vet -> act -> log.

export const DONE_STATUSES = /^(done|closed|resolved)$/i;

export const BUCKETS = {
  SHIP_BLOCKER: "ship-blocker",
  AT_RISK: "at-risk",
  NEEDS_OWNER: "needs-owner",
  STALE: "stale",
  OK: "ok",
};

/**
 * Score one Jira issue.
 * @param {object} issue - normalised issue: { key, summary, status, priority, assignee, updated, duedate, flagged, linksOut, linksIn, commentsCount }
 * @param {object} ctx - enrichment: { ownerOpenCount, goals: [{name}], teams: [{name}], ownerName }
 * @returns {{ score:number, reasons:string[], bucket:string }}
 */
export function scoreIssue(issue, ctx = {}) {
  let score = 0;
  const reasons = [];
  const now = Date.now();
  const updatedMs = issue.updated ? Date.now() - new Date(issue.updated).getTime() : null;
  const daysStale = updatedMs != null ? updatedMs / 86400000 : null;

  // 1. Blocked / flagged
  if (issue.flagged) {
    score += 30;
    reasons.push("Flagged as blocked");
  }
  const blocks = (issue.linksOut || []).filter((l) => /block/i.test(l.type || ""));
  if (blocks.length > 0) {
    const pts = Math.min(30, blocks.length * 10);
    score += pts;
    reasons.push(`Blocks ${blocks.length} other work item${blocks.length > 1 ? "s" : ""}`);
  }
  const blockedBy = (issue.linksIn || []).filter((l) => /block/i.test(l.type || ""));
  if (blockedBy.length > 0) {
    score += 10;
    reasons.push(`Blocked by ${blockedBy.length} work item${blockedBy.length > 1 ? "s" : ""}`);
  }

  // 2. Owner
  if (!issue.assignee) {
    score += 15;
    reasons.push("No assignee");
  } else if (typeof ctx.ownerOpenCount === "number" && ctx.ownerOpenCount >= 5) {
    score += 15;
    reasons.push(`Assignee ${ctx.ownerName || "owner"} already carries ${ctx.ownerOpenCount} open items`);
  }
  // Team membership (from Teamwork Graph) — context only, no points: it names the
  // team in the briefing so Rovo can say who carries the load together.
  const teams = ctx.teams || [];
  if (teams.length > 0) {
    reasons.push(`Assignee is in team: ${teams.map((t) => t.name).join(", ")}`);
  }

  // 3. Staleness
  if (daysStale != null && daysStale >= 14) {
    score += 10;
    reasons.push(`No update in ${Math.floor(daysStale)} days`);
  } else if (daysStale != null && daysStale >= 7) {
    score += 5;
    reasons.push(`No update in ${Math.floor(daysStale)} days`);
  }

  // 4. Due date pressure
  if (issue.duedate) {
    const dueInDays = (new Date(issue.duedate).getTime() - now) / 86400000;
    if (dueInDays < 0) {
      score += 15;
      reasons.push(`Overdue by ${Math.ceil(-dueInDays)} day${Math.ceil(-dueInDays) > 1 ? "s" : ""}`);
    } else if (dueInDays <= 3) {
      score += 15;
      reasons.push(`Due in ${Math.max(0, Math.floor(dueInDays))} day${Math.floor(dueInDays) === 1 ? "" : "s"}`);
    }
  }

  // 5. Goal linkage (from Teamwork Graph)
  const goals = ctx.goals || [];
  if (goals.length > 0) {
    score += 10;
    reasons.push(`Linked to goal: ${goals[0].name}`);
  }

  // 6. Hidden blocker: low priority but high blast radius
  const lowPriority = /^(lowest|low)$/i.test(issue.priority || "");
  if (lowPriority && blocks.length >= 2) {
    reasons.push("Low priority but blocks multiple items — hidden blocker");
  }

  score = Math.min(100, score);

  let bucket = BUCKETS.OK;
  if (score >= 60) bucket = BUCKETS.SHIP_BLOCKER;
  else if (score >= 40) bucket = BUCKETS.AT_RISK;
  else if (!issue.assignee) bucket = BUCKETS.NEEDS_OWNER;
  else if (daysStale != null && daysStale >= 14) bucket = BUCKETS.STALE;

  return { score, reasons, bucket };
}

/**
 * Verdict for a whole project briefing.
 * @param {Array} scored - scored issues [{ score, bucket, ... }]
 * @returns {"SHIP"|"SHIP WITH RISKS"|"NO SHIP"}
 */
export function projectVerdict(scored) {
  const blockers = scored.filter((s) => s.bucket === BUCKETS.SHIP_BLOCKER).length;
  const atRisk = scored.filter((s) => s.bucket === BUCKETS.AT_RISK).length;
  if (blockers >= 3) return "NO SHIP";
  if (blockers >= 1 || atRisk >= 5) return "SHIP WITH RISKS";
  return "SHIP";
}

/**
 * Risk gates (vet step): never act on these.
 * @param {object} issue - normalised issue
 * @returns {string|null} reason to skip, or null if actionable
 */
export function vetIssue(issue) {
  if (DONE_STATUSES.test(issue.status || "")) return "already done/closed";
  return null;
}
