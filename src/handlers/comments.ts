import type { Probot } from "probot";
import { handleIssueComment } from "../commands/dispatch.js";
import { parseCommand } from "../commands/parse.js";
import { isTarget } from "../config.js";
import type { Coordinator } from "../services/coordination.js";

export function registerCommentHandlers(app: Probot, coordinator: Coordinator): void {
  app.on("issue_comment.created", async (context) => {
    const { issue, comment, sender, repository } = context.payload;
    if (
      !isTarget(repository) ||
      !issue.pull_request ||
      !parseCommand(comment.body) ||
      !comment.id ||
      !sender.id ||
      context.isBot ||
      sender.type !== "User" ||
      comment.user?.type !== "User" ||
      comment.user.login !== sender.login ||
      comment.user.id !== sender.id
    )
      return;
    await coordinator.once(String(comment.id), () =>
      coordinator.run(issue.number, () => handleIssueComment(context)),
    );
  });
}
