import type { Probot } from "probot";
import type { Refresh } from "./refresh.js";
export function registerReviewHandlers(app: Probot, refresh: Refresh): void {
  app.on(
    [
      "pull_request_review.submitted",
      "pull_request_review.edited",
      "pull_request_review.dismissed",
    ],
    async (context) => {
      await refresh(context, context.payload.pull_request.number);
    },
  );
}
