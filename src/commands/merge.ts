import type { GitHubClient, RepoRef } from "../github/client.js";
import { getRepositoryMergeMethods, mergePullRequest } from "../github/pull-requests.js";
import { analyzePullRequest, renderStatusSnapshot } from "../services/pr-analysis.js";

export async function runMergeCommand(
  octokit: GitHubClient,
  target: RepoRef & { pull_number: number },
  option?: string,
): Promise<string> {
  const first = await analyzePullRequest(octokit, target);
  if (option === "--dry-run")
    return "**Merge preview. No changes made.**\n\n" + renderStatusSnapshot(first);
  if (first.pull.merged) return `PR #${first.pull.number} is already merged.`;
  if (option && !first.pull.headSha.startsWith(option.toLowerCase()))
    return denyMerge(["the requested commit is no longer the PR head"]);
  if (!first.mergeDecision.allowed) return denyMerge(first.mergeDecision.reasons);
  const mergeMethod = await getRepositoryMergeMethods(octokit, target);
  const latest = await analyzePullRequest(octokit, target);
  if (latest.pull.headSha !== first.pull.headSha)
    return denyMerge(["pull request head SHA changed during merge evaluation"]);
  if (latest.pull.merged) return `PR #${latest.pull.number} is already merged.`;
  if (!latest.mergeDecision.allowed) return denyMerge(latest.mergeDecision.reasons);
  const mergedSha = await mergePullRequest(octokit, {
    owner: target.owner,
    repo: target.repo,
    pull_number: target.pull_number,
    sha: latest.pull.headSha,
    merge_method: mergeMethod,
  });
  const commit = mergedSha ? " at `" + mergedSha.slice(0, 12) + "`" : "";
  return `Merged PR #${latest.pull.number} with ${mergeMethod}${commit}.`;
}

function denyMerge(reasons: readonly string[]): string {
  return [
    "DO NOT MERGE",
    "",
    "Blockers",
    ...reasons.map((reason) => `- ${reason}`),
    "",
    "Resolve the blockers, then request the merge again.",
  ].join("\n");
}
