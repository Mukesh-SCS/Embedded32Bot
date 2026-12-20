import { BOT_NAME } from "../config.js";

export type ParsedCommand = { name: string; args: string[] };

// Only stand-alone commands. Quoted text and fenced code are never interpreted.
const COMMAND_PATTERN = new RegExp(
  `^@${BOT_NAME}(?:\\[bot\\])?[ \\t]+([a-z][a-z0-9-]{0,39})(?:[ \\t]+(.+))?$`,
  "i",
);

export function parseCommand(commentBody: string): ParsedCommand | undefined {
  const normalized = commentBody.trim();
  if (!normalized || normalized.length > 512 || /[\r\n\u2028\u2029]/.test(normalized)) return;
  const match = COMMAND_PATTERN.exec(normalized);
  if (!match?.[1]) return;
  const name = match[1].toLowerCase();
  const args =
    match[2]
      ?.trim()
      .split(/[ \t]+/)
      .filter(Boolean) ?? [];
  return { name: name === "rerun" || name === "retry" ? "rerun-ci" : name, args };
}
