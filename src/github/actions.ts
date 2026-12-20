import type { GitHubClient, RepoRef } from "./client.js";
import type { PullRequestData } from "./pull-requests.js";

// These are the three PR workflows in Embedded32. Never rerun a release,
// a Pages deployment or a push workflow just because it shares a commit.
export const PR_WORKFLOWS = {
  ci: ".github/workflows/ci.yml",
  codeql: ".github/workflows/codeql.yml",
  dependencies: ".github/workflows/dependency-review.yml",
} as const;
export type WorkflowPath = (typeof PR_WORKFLOWS)[keyof typeof PR_WORKFLOWS];
export const isPrWorkflow = (path: string): path is WorkflowPath =>
  Object.values<string>(PR_WORKFLOWS).includes(path);

export type WorkflowRun = {
  id: number;
  suiteId: number | null;
  path: WorkflowPath;
  status: string;
  conclusion: string | null;
};

export async function listPrWorkflows(
  octokit: GitHubClient,
  target: RepoRef,
  pull: PullRequestData,
): Promise<WorkflowRun[]> {
  const latest = new Map<WorkflowPath, WorkflowRun>();
  const runs = await octokit.paginate(octokit.rest.actions.listWorkflowRunsForRepo, {
    owner: target.owner,
    repo: target.repo,
    head_sha: pull.headSha,
    event: "pull_request",
    per_page: 100,
  });
  for (const run of runs) {
    if (run.event !== "pull_request" || run.head_sha !== pull.headSha || !isPrWorkflow(run.path))
      continue;
    const prs = run.pull_requests ?? [];
    // GitHub omits linked PRs on some forks. In that case require a matching
    // branch AND source repository. Never infer a match from a branch name alone.
    if (prs.length) {
      if (
        !prs.some(
          (p) =>
            p.number === pull.number &&
            p.head.sha === pull.headSha &&
            p.base.ref === pull.baseBranch,
        )
      )
        continue;
    } else if (
      !pull.headRepoId ||
      run.head_repository?.id !== pull.headRepoId ||
      !pull.headRef ||
      run.head_branch !== pull.headRef
    ) {
      continue;
    }

    const prior = latest.get(run.path);
    if (prior && prior.id >= run.id) continue;
    latest.set(run.path, {
      id: run.id,
      suiteId: run.check_suite_id ?? null,
      path: run.path,
      status: run.status ?? "",
      conclusion: run.conclusion,
    });
  }
  return [...latest.values()];
}

export async function rerunFailedJobs(
  octokit: GitHubClient,
  target: RepoRef & { run_id: number },
): Promise<void> {
  await octokit.rest.actions.reRunWorkflowFailedJobs({
    owner: target.owner,
    repo: target.repo,
    run_id: target.run_id,
  });
}
