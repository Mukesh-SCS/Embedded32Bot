import type { Probot } from "probot";
import { isTarget, TARGET_OWNER, TARGET_REPOSITORY } from "../config.js";
import { isPrWorkflow } from "../github/actions.js";
import { listPullsForCommit } from "../github/pull-requests.js";
import type { Refresh } from "./refresh.js";

export function registerCheckHandlers(app: Probot, refresh: Refresh): void {
  async function update(
    context: Parameters<Refresh>[0],
    sha: string,
    prs: readonly ({ number: number } | null)[] | null | undefined,
  ) {
    if (!isTarget(context.payload.repository) || !sha) return;
    const linked = prs?.flatMap((p) => (p ? [p.number] : [])) ?? [];
    const numbers = linked.length
      ? linked
      : await listPullsForCommit(context.octokit, {
          owner: TARGET_OWNER,
          repo: TARGET_REPOSITORY,
          commit_sha: sha,
        });
    for (const number of new Set(numbers)) await refresh(context, number, sha);
  }
  app.on(["check_run.completed", "check_run.rerequested", "check_run.created"], async (c) => {
    const run = c.payload.check_run;
    await update(c, run.head_sha, run.pull_requests);
  });
  app.on(
    ["check_suite.completed", "check_suite.requested", "check_suite.rerequested"],
    async (c) => {
      const suite = c.payload.check_suite;
      await update(c, suite.head_sha, suite.pull_requests);
    },
  );
  app.on(
    ["workflow_run.requested", "workflow_run.in_progress", "workflow_run.completed"],
    async (c) => {
      const run = c.payload.workflow_run;
      if (run.event === "pull_request" && isPrWorkflow(run.path))
        await update(c, run.head_sha, run.pull_requests);
    },
  );
}
