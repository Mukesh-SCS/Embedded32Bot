import type { GitHubClient } from "../github/client.js";
import { isTarget, TARGET_OWNER, TARGET_REPOSITORY } from "../config.js";
import { githubErrorFields, safeGitHubError } from "../github/errors.js";
import { refreshPullRequest } from "../services/pr-analysis.js";
import type { Coordinator } from "../services/coordination.js";

type EventContext = {
  octokit: GitHubClient;
  log: { error: (fields: object, message: string) => void };
  id: string;
  name: string;
  payload: { repository: { name: string; owner: { login: string } } };
};

export function createRefresh(coordinator: Coordinator) {
  // Coalesce bursts from Actions. Never swallow a newer event that arrived
  // while an earlier refresh was already reading data.
  const pending = new Map<string, Promise<void>>();
  return async (context: EventContext, number: number, sha?: string): Promise<void> => {
    if (!isTarget(context.payload.repository)) return;
    const key = number + "/" + (sha ?? "");
    const current = pending.get(key);
    if (current && sha) return current;
    const job = coordinator.run(number, async () => {
      pending.delete(key);
      try {
        await refreshPullRequest(
          context.octokit,
          { owner: TARGET_OWNER, repo: TARGET_REPOSITORY, pull_number: number },
          sha,
        );
      } catch (error) {
        const { github_status, github_request_id } = githubErrorFields(error);
        context.log.error(
          {
            event: context.name,
            delivery_id: context.id,
            pr_number: number,
            github_status,
            github_request_id,
          },
          "PR refresh failed",
        );
        throw safeGitHubError(
          "PR refresh failed. Check GitHub App access and delivery logs.",
          error,
        );
      }
    });
    pending.set(key, job);
    return job;
  };
}
export type Refresh = ReturnType<typeof createRefresh>;
