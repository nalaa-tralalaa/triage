// Jira REST helpers (as the user, via @forge/api).
import api, { route } from "@forge/api";

const ISSUE_FIELDS = [
  "summary",
  "status",
  "priority",
  "assignee",
  "reporter",
  "updated",
  "duedate",
  "issuelinks",
  "comment",
].join(",");

/**
 * Normalise a Jira issue into the shape the scoring engine expects.
 */
export function normaliseIssue(raw) {
  const f = raw.fields || {};
  const linksOut = [];
  const linksIn = [];
  for (const link of f.issuelinks || []) {
    if (link.outwardIssue) linksOut.push({ type: link.type?.outward || link.type?.name || "", key: link.outwardIssue.key });
    if (link.inwardIssue) linksIn.push({ type: link.type?.inward || link.type?.name || "", key: link.inwardIssue.key });
  }
  return {
    key: raw.key,
    id: raw.id,
    summary: f.summary || "",
    status: f.status?.name || "",
    statusCategory: f.status?.statusCategory?.key || "",
    priority: f.priority?.name || "",
    assignee: f.assignee ? { accountId: f.assignee.accountId, name: f.assignee.displayName } : null,
    reporter: f.reporter?.displayName || null,
    updated: f.updated || null,
    duedate: f.duedate || null,
    flagged: Boolean(f.flagged),
    linksOut,
    linksIn,
    commentsCount: f.comment?.total || 0,
    webUrl: null,
  };
}

export function isDone(issue) {
  return /^(done|closed|resolved)$/i.test(issue.status || "") || issue.statusCategory === "done";
}

/**
 * Search open issues in a project (JQL), newest-updated first.
 * Returns { ok, issues, total, error }.
 */
export async function searchOpenIssues(projectKey, maxResults = 50) {
  const jql = `project = ${projectKey} AND statusCategory != Done ORDER BY updated DESC`;
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jql, maxResults, fields: ISSUE_FIELDS.split(",") }),
  });
  if (!res.ok) return { ok: false, issues: [], total: 0, error: `Jira search failed (${res.status})` };
  const json = await res.json();
  const issues = (json.issues || []).map(normaliseIssue);
  return { ok: true, issues, total: json.total || issues.length, error: null };
}

/**
 * Read one issue by key.
 */
export async function getIssue(issueKey) {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=${ISSUE_FIELDS}`
  );
  if (res.status === 404) return { ok: false, issue: null, error: `${issueKey} does not exist or you cannot see it.` };
  if (!res.ok) return { ok: false, issue: null, error: `Could not read ${issueKey} (${res.status}).` };
  return { ok: true, issue: normaliseIssue(await res.json()), error: null };
}

/**
 * Resolve a project key from an open work item key (e.g. ORB-12 -> ORB).
 */
export function projectOfIssueKey(issueKey) {
  const m = String(issueKey || "").trim().toUpperCase().match(/^([A-Z][A-Z0-9]+)-\d+$/);
  return m ? m[1] : null;
}

/**
 * Post a comment on an issue (as the user).
 */
export async function addComment(issueKey, bodyText) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      body: {
        type: "doc",
        version: 1,
        content: [{ type: "paragraph", content: [{ type: "text", text: bodyText }] }],
      },
    }),
  });
  if (!res.ok) return { ok: false, error: `Could not comment on ${issueKey} (${res.status}).` };
  return { ok: true, error: null };
}

/**
 * Set an issue's priority (as the user).
 */
export async function setPriority(issueKey, priorityName) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { priority: { name: priorityName } } }),
  });
  if (!res.ok) return { ok: false, error: `Could not set priority on ${issueKey} (${res.status}).` };
  return { ok: true, error: null };
}

/**
 * Look up a Jira user by name or email (as the user).
 */
export async function findPerson(text) {
  const res = await api.asUser().requestJira(route`/rest/api/3/user/search?query=${text}&maxResults=5`);
  if (!res.ok) return { error: `user search failed (${res.status})` };
  const users = (await res.json()).filter((u) => u.accountType === "atlassian" && u.active);
  if (users.length === 0) return { error: `no active person matches "${text}"` };
  if (users.length > 1) {
    return { error: `"${text}" matches ${users.length} people: ${users.map((u) => u.displayName).join(", ")}. Ask which one.` };
  }
  return { accountId: users[0].accountId, name: users[0].displayName };
}

export async function personName(accountId) {
  const res = await api.asUser().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
  return res.ok ? (await res.json()).displayName : accountId;
}
