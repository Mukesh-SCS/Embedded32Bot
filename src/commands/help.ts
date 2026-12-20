import { BOT_MENTION } from "../config.js";
import type { ParsedCommand } from "./parse.js";

export const HELP_COMMAND = "help";

export function isHelpCommand(command: ParsedCommand): boolean {
  return command.name === HELP_COMMAND && command.args.length === 0;
}

export function renderHelp(): string {
  const commands = [
    ["help", "Show this guide", "Anyone"],
    ["status", "Explain CI, reviews and blockers", "Anyone"],
    ["merge --dry-run", "Check readiness without merging", "Anyone"],
    ["recheck", "Refresh labels and the PR summary", "Author or write+"],
    ["rerun-ci", "Retry failed PR workflows on this commit", "Write+"],
    ["label status:blocked", "Block a merge", "Write+"],
    ["label -status:blocked", "Remove the manual block", "Write+"],
    ["merge", "Merge the reviewed commit if all gates pass", "Maintain or admin"],
    ["revert", "Open a separate revert PR", "Maintain or admin"],
  ];
  return [
    "### Embedded32Bot commands",
    "Post one command as a new, single-line comment in the PR conversation.",
    "",
    "| Command | Action | Who |",
    "| --- | --- | --- |",
    ...commands.map(
      ([cmd, action, who]) =>
        "| `" + BOT_MENTION + " " + cmd + "` | " + action + " | " + who + " |",
    ),
    "",
    "For a specific revision, append the first 12 or more characters of its commit SHA to `@embedded32bot merge`. A blocked request never queues a later merge.",
  ].join("\n");
}
