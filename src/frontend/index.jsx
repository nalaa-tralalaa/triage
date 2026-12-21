import React, { useCallback, useEffect, useState } from "react";
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from "@forge/react";
import { invoke } from "@forge/bridge";

function verdictAppearance(verdict) {
  if (verdict === "SHIP") return "success";
  if (verdict === "NO SHIP") return "removed";
  return "inprogress";
}

function IssueList({ title, issues }) {
  if (!issues?.length) return null;
  return (
    <Stack space="space.100">
      <Heading as="h3">{title}</Heading>
      {issues.map((issue) => (
        <Box key={issue.key} padding="space.150">
          <Stack space="space.050">
            <Text>
              <Lozenge appearance={issue.score >= 60 ? "removed" : issue.score >= 40 ? "moved" : "default"}>
                {String(issue.score)}
              </Lozenge>{" "}
              {issue.key} — {issue.summary}
            </Text>
            <Text>
              {issue.status} · {issue.priority || "No priority"} · {issue.assignee || "No assignee"}
            </Text>
            {(issue.reasons || []).map((reason) => (
              <Text key={reason}>• {reason}</Text>
            ))}
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}

const App = () => {
  const context = useProductContext();
  const projectKey = context?.extension?.project?.key || "";
  const [briefing, setBriefing] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await invoke("getBriefing", { projectKey });
      if (result?.error) setError(result.error);
      else setBriefing(result);
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      setLoading(false);
    }
  }, [projectKey]);

  useEffect(() => {
    if (projectKey) load();
  }, [load, projectKey]);

  if (!projectKey) {
    return (
      <Stack space="space.200">
        <Heading as="h1">Ship Briefing</Heading>
        <SectionMessage appearance="warning" title="Project context missing">
          <Text>Open Triage from a Jira project so it knows which project to read.</Text>
        </SectionMessage>
      </Stack>
    );
  }

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading as="h1">Ship Briefing</Heading>
        <Text>
          Triage reads open work in {projectKey}, scores ship risk with Jira and Teamwork Graph context, and shows the
          reasons behind every score.
        </Text>
        <Button appearance="primary" onClick={load} isDisabled={loading}>
          Refresh briefing
        </Button>
      </Stack>

      {loading && (
        <Stack space="space.100">
          <Spinner />
          <Text>Reading Jira and Teamwork Graph…</Text>
        </Stack>
      )}

      {error && !loading && (
        <SectionMessage appearance="error" title="Triage could not finish">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {briefing && !loading && (
        <Stack space="space.300">
          <Stack space="space.100">
            <Heading as="h2">
              <Lozenge appearance={verdictAppearance(briefing.verdict)}>{briefing.verdict}</Lozenge>
            </Heading>
            <Text>
              {briefing.openIssues} open work items · {briefing.shipBlockers?.length || 0} ship blockers ·{" "}
              {briefing.atRisk?.length || 0} at risk · {briefing.needsOwner?.length || 0} need an owner ·{" "}
              {briefing.okCount || 0} ok
            </Text>
            {briefing.generatedAt && <Text>Generated {new Date(briefing.generatedAt).toLocaleString()}</Text>}
          </Stack>

          <IssueList title="Ship blockers" issues={briefing.shipBlockers} />
          <IssueList title="At risk" issues={briefing.atRisk} />
          <IssueList title="Needs owner" issues={briefing.needsOwner} />
          <IssueList title="Stale" issues={briefing.stale} />

          {(briefing.notes || []).length > 0 && (
            <SectionMessage appearance="warning" title="Some context may be incomplete">
              {briefing.notes.map((note) => (
                <Text key={note}>• {note}</Text>
              ))}
            </SectionMessage>
          )}
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(<App />);
