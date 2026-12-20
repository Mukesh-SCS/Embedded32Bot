import type { CheckSummary } from "../policy/merge.js";
import {
  evaluateChecks,
  isRequiredCheckName,
  type CheckRunInput,
  type RequiredCheckName,
} from "../policy/required-checks.js";
import type { GitHubClient, RepoRef } from "./client.js";
import { PR_WORKFLOWS, type WorkflowPath, type WorkflowRun } from "./actions.js";

const sources: Record<RequiredCheckName, WorkflowPath> = {
  "Verify (Node 20)": PR_WORKFLOWS.ci,
  "Verify (Node 22)": PR_WORKFLOWS.ci,
  "Verify (Windows, Node 20)": PR_WORKFLOWS.ci,
  "Analyze JavaScript/TypeScript": PR_WORKFLOWS.codeql,
  "Review dependencies": PR_WORKFLOWS.dependencies,
};

export type CheckRun = CheckRunInput & {
  suiteId?: number;
  app?: string;
  appId?: number;
  headSha?: string;
};

export async function listCheckRuns(
  octokit: GitHubClient,
  target: RepoRef & { ref: string },
): Promise<CheckRun[]> {
  const runs = await octokit.paginate(octokit.rest.checks.listForRef, {
    owner: target.owner,
    repo: target.repo,
    ref: target.ref,
    per_page: 100,
    filter: "all",
  });
  return runs.map((run) => ({
    id: run.id,
    name: run.name,
    status: run.status,
    conclusion: run.conclusion,
    suiteId: run.check_suite?.id,
    app: run.app?.slug,
    appId: run.app?.id,
    headSha: run.head_sha,
  }));
}

export function summarizeChecks(runs: readonly CheckRun[]): CheckSummary {
  return evaluateChecks(runs);
}

// A green badge with the right job name from a different app, PR, workflow
// or earlier suite is not evidence that this PR passed the required job.
export function verifiedChecks(
  runs: readonly CheckRun[],
  workflows: readonly WorkflowRun[],
  sha: string,
): CheckSummary {
  const filtered = runs.filter((run) => {
    if (!isRequiredCheckName(run.name)) return true;
    const path = sources[run.name];
    return (
      run.app === "github-actions" &&
      run.appId === 15368 &&
      run.headSha === sha &&
      Boolean(run.suiteId) &&
      workflows.some((w) => w.path === path && w.suiteId === run.suiteId)
    );
  });
  const checks = summarizeChecks(filtered);
  for (const check of checks.required) {
    const workflow = workflows.find((w) => w.path === sources[check.name]);
    if (!workflow) continue;
    check.runId = workflow.id;
    // A new attempt can expose green jobs from the previous attempt.
    if (workflow.status !== "completed" && check.state === "passed") check.state = "pending";
  }
  // Preserve the individual job results if a workflow's other jobs failed.
  for (const workflow of workflows) {
    if (workflow.status !== "completed" || workflow.conclusion === "success") continue;
    const related = checks.required.filter((c) => sources[c.name] === workflow.path);
    if (related.every((c) => c.state === "passed")) {
      (checks.workflowFailures ??= []).push(workflow.path);
    }
  }
  return checks;
}
