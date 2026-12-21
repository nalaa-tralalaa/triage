// Triage: three Rovo actions.
// Loop (adapted from Nala Trader): read -> score -> vet -> act -> log.
// Every action returns JSON; Rovo writes the prose. Anything partial goes into `notes`.
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { twg, twgAll, Q, userAri, workItemAri } from "./twg.js";
import { scoreIssue as score, projectVerdict, vetIssue, BUCKETS } from "./scoring.js";
import {
  searchOpenIssues,
  getIssue,
  projectOfIssueKey,
  addComment,
  setPriority,
  personName,
} from "./jira.js";

const log = (event, data) => console.log(JSON.stringify({ triage: event, ...data }));

const askerOf = (payload) => payload?.context?.accountId || null;
const contextIssueKey = (payload) => payload?.context?.jira?.issueKey || payload?.issueKey || null;

// Enrich one normalised issue with Teamwork Graph context:
// owner's open workload + linked goals + owner's teams. Never throws; notes record gaps.
async function enrichIssue(issue, cloudId, notes) {
  const ctx = { ownerOpenCount: null, ownerName: issue.assignee?.name || null, goals: [], teams: [] };
  const jobs = [];

  if (issue.assignee) {
    jobs.push(
      twgAll("assignedWork", Q.assignedWork, { userId: userAri(issue.assignee.accountId) }, "atlassianUserAssignedJiraWorkItems", 2)
        .then((r) => {
          if (!r.ok) notes.push(`workload for ${ctx.ownerName} could not be read: ${r.error}`);
          else {
            const open = r.nodes.filter((n) => n.status?.name && !/^(done|closed|resolved)$/i.test(n.status.name));
            ctx.ownerOpenCount = open.length;
            if (!r.complete) notes.push(`workload for ${ctx.ownerName} may be incomplete`);
          }
        })
    );
    // Teams the assignee belongs to (org-level, no siteId needed) — this is what
    // makes the briefing name the team instead of only citing individual workload.
    jobs.push(
      twgAll("userTeams", Q.userTeams, { userId: userAri(issue.assignee.accountId) }, "atlassianUserInTeams", 1)
        .then((r) => {
          if (!r.ok) notes.push(`teams for ${ctx.ownerName} could not be read: ${r.error}`);
          else ctx.teams = r.nodes.map((t) => ({ name: t.displayName }));
        })
    );
  }

  if (cloudId && issue.id) {
    jobs.push(
      twgAll("workItemGoals", Q.workItemGoals, { id: workItemAri(cloudId, issue.id) }, "jiraWorkItemGoals")
        .then((r) => {
          if (!r.ok) notes.push(`goals for ${issue.key} could not be read: ${r.error}`);
          else ctx.goals = r.nodes.map((g) => ({ name: g.name, url: g.url }));
        })
    );
  }

  await Promise.all(jobs);
  return ctx;
}

function bucketize(scored) {
  const byBucket = {
    [BUCKETS.SHIP_BLOCKER]: [],
    [BUCKETS.AT_RISK]: [],
    [BUCKETS.NEEDS_OWNER]: [],
    [BUCKETS.STALE]: [],
    [BUCKETS.OK]: [],
  };
  for (const s of scored) byBucket[s.bucket].push(s);
  return byBucket;
}

// Action 1: triage a whole project.
export async function triageProject(payload) {
  const t0 = Date.now();
  const notes = [];

  let projectKey = String(payload?.projectKey || "").trim().toUpperCase();
  if (!projectKey) {
    const ctxKey = contextIssueKey(payload);
    projectKey = projectOfIssueKey(ctxKey);
  }
  if (!projectKey) return { error: "Which project? Give me a project key such as ORB." };

  const found = await searchOpenIssues(projectKey, 50);
  if (!found.ok) return { error: found.error };
  if (found.issues.length === 0) {
    return { project: projectKey, verdict: "SHIP", openIssues: 0, message: "No open work items — nothing blocking the ship.", notes };
  }

  const cloudId = payload?.context?.cloudId || null;

  // Base score from Jira fields only (fast), then enrich the riskiest few with Teamwork Graph.
  const base = found.issues.map((issue) => ({ issue, ...score(issue, {}) }));
  base.sort((a, b) => b.score - a.score);
  const topN = base.slice(0, 8);

  // Enrich in parallel, with a soft time guard so Rovo's ~20 s action window is respected.
  await Promise.all(
    topN.map(async (row) => {
      if (Date.now() - t0 > 14000) {
        notes.push("enrichment stopped early to stay in time");
        return;
      }
      const ctx = await enrichIssue(row.issue, cloudId, notes);
      const rescored = score(row.issue, ctx);
      row.score = rescored.score;
      row.reasons = rescored.reasons;
      row.bucket = rescored.bucket;
      row.ownerOpenCount = ctx.ownerOpenCount;
      row.goals = ctx.goals;
      row.teams = ctx.teams;
    })
  );

  const scored = base
    .sort((a, b) => b.score - a.score)
    .map(({ issue, score: s, reasons, bucket, ownerOpenCount, goals, teams }) => ({
      key: issue.key,
      summary: issue.summary,
      status: issue.status,
      priority: issue.priority,
      assignee: issue.assignee?.name || null,
      updated: issue.updated,
      duedate: issue.duedate,
      score: s,
      bucket,
      reasons,
      ownerOpenCount: ownerOpenCount ?? null,
      goals: goals || [],
      teams: teams || [],
    }));

  const verdict = projectVerdict(scored);
  const buckets = bucketize(scored);

  const briefing = {
    project: projectKey,
    verdict,
    generatedAt: new Date().toISOString(),
    openIssues: found.issues.length,
    totalKnown: found.total,
    shipBlockers: buckets[BUCKETS.SHIP_BLOCKER],
    atRisk: buckets[BUCKETS.AT_RISK],
    needsOwner: buckets[BUCKETS.NEEDS_OWNER],
    stale: buckets[BUCKETS.STALE],
    okCount: buckets[BUCKETS.OK].length,
    notes: [...new Set(notes)],
  };

  // Log the briefing for the dashboard/history (best effort).
  try {
    await kvs.set(`briefing:${projectKey}`, briefing);
  } catch (e) {
    notes.push(`briefing could not be saved: ${String(e?.message || e).slice(0, 80)}`);
  }

  log("triage-project", { ms: Date.now() - t0, project: projectKey, open: found.issues.length, verdict, notes: notes.length });
  return briefing;
}

// Action 2: deep-dive one work item.
export async function scoreIssue(payload) {
  const t0 = Date.now();
  const notes = [];

  const key = String(payload?.issueKey || contextIssueKey(payload) || "").trim().toUpperCase();
  if (!key) return { error: "Which work item? Give me a key such as ORB-12." };

  const found = await getIssue(key);
  if (!found.ok) return { error: found.error };
  const issue = found.issue;

  const cloudId = payload?.context?.cloudId || null;
  const ctx = await enrichIssue(issue, cloudId, notes);

  // Recent commenters (Teamwork Graph, last 90 days).
  let commenters = [];
  if (cloudId && issue.id) {
    const r = await twgAll("workItemComments", Q.workItemComments, { id: workItemAri(cloudId, issue.id), since: "P90D" }, "jiraWorkItemComments");
    if (!r.ok) notes.push(`comments could not be read: ${r.error}`);
    else {
      const byAuthor = new Map();
      for (const c of r.nodes) {
        const name = c.author?.name || "unknown";
        const row = byAuthor.get(name) || { name, comments: 0, lastAt: null };
        row.comments += 1;
        if (!row.lastAt || c.createdAt > row.lastAt) row.lastAt = c.createdAt;
        byAuthor.set(name, row);
      }
      commenters = [...byAuthor.values()].sort((a, b) => b.comments - a.comments);
    }
  }

  const scored = score(issue, ctx);
  log("score-issue", { ms: Date.now() - t0, key, score: scored.score, bucket: scored.bucket });
  return {
    workItem: {
      key: issue.key,
      summary: issue.summary,
      status: issue.status,
      priority: issue.priority,
      assignee: issue.assignee?.name || null,
      reporter: issue.reporter,
      updated: issue.updated,
      duedate: issue.duedate,
    },
    score: scored.score,
    bucket: scored.bucket,
    reasons: scored.reasons,
    ownerOpenCount: ctx.ownerOpenCount,
    goals: ctx.goals,
    teams: ctx.teams,
    commentersLast90Days: commenters,
    notes: [...new Set(notes)],
  };
}

// Action 3: apply an approved triage decision (writes only — call after explicit user approval).
export async function applyTriage(payload) {
  const t0 = Date.now();
  const results = [];
  const notes = [];

  const targetKey = String(payload?.commentTargetKey || "").trim().toUpperCase();
  const summary = String(payload?.summary || "").trim();
  if (targetKey && summary) {
    const r = await addComment(targetKey, summary);
    results.push({ action: "comment", key: targetKey, ok: r.ok, error: r.error || null });
    if (!r.ok) notes.push(r.error);
  }

  let updates = [];
  try {
    updates = JSON.parse(String(payload?.priorityUpdates || "[]"));
    if (!Array.isArray(updates)) updates = [];
  } catch {
    return { error: "priorityUpdates must be a JSON array like [{\"key\":\"ORB-12\",\"priority\":\"Highest\"}]." };
  }

  for (const u of updates.slice(0, 10)) {
    const key = String(u?.key || "").trim().toUpperCase();
    const priority = String(u?.priority || "").trim();
    if (!key || !priority) continue;
    const found = await getIssue(key);
    if (!found.ok) {
      results.push({ action: "set-priority", key, ok: false, error: found.error });
      continue;
    }
    const skip = vetIssue(found.issue);
    if (skip) {
      results.push({ action: "set-priority", key, ok: false, error: `skipped: ${skip}` });
      continue;
    }
    const r = await setPriority(key, priority);
    results.push({ action: "set-priority", key, priority, ok: r.ok, error: r.error || null });
    if (!r.ok) notes.push(r.error);
  }

  log("apply-triage", { ms: Date.now() - t0, results: results.length });
  return { applied: results, notes: [...new Set(notes)] };
}
