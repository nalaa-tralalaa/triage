import { makeResolver } from "@forge/resolver";
import { kvs } from "@forge/kvs";
import { triageProject } from "../index.js";

function projectKeyFrom(req) {
  return String(
    req?.payload?.projectKey ||
      req?.context?.extension?.project?.key ||
      req?.context?.extension?.projectKey ||
      ""
  )
    .trim()
    .toUpperCase();
}

// Use the named makeResolver export: @forge/resolver ships CommonJS with the
// Resolver class on exports.default, so in this ESM ("type": "module") app a
// default import binds the whole namespace object and `new Resolver()` throws
// "out_namespaceObject is not a constructor" in the Forge bundle.
export const handler = makeResolver({
  getStoredBriefing: async (req) => {
    const projectKey = projectKeyFrom(req);
    if (!projectKey) return { error: "No Jira project key was found in this page context." };
    const briefing = await kvs.get(`briefing:${projectKey}`);
    return briefing || { project: projectKey, empty: true };
  },

  getBriefing: async (req) => {
    const projectKey = projectKeyFrom(req);
    if (!projectKey) return { error: "No Jira project key was found in this page context." };
    return triageProject({
      projectKey,
      context: {
        cloudId: req?.context?.cloudId || null,
        accountId: req?.context?.accountId || null,
      },
    });
  },
});
