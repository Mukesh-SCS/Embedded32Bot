import type { Probot } from "probot";
import type { Refresh } from "./refresh.js";

export function registerPullRequestHandlers(app: Probot, refresh: Refresh): void {
  app.on(
    [
      "pull_request.opened",
      "pull_request.reopened",
      "pull_request.edited",
      "pull_request.synchronize",
      "pull_request.ready_for_review",
      "pull_request.converted_to_draft",
      "pull_request.closed",
    ],
    async (context) => {
      await refresh(context, context.payload.pull_request.number);
    },
  );
  // Ignore our classification labels to prevent a webhook loop.
  app.on(["pull_request.labeled", "pull_request.unlabeled"], async (context) => {
    if (context.payload.label?.name.toLowerCase() === "status: blocked")
      await refresh(context, context.payload.pull_request.number);
  });
}
