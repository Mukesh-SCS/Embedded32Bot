import { BOT_NAME } from "./config.js";

export const requiredEvents = [
  "issue_comment",
  "pull_request",
  "pull_request_review",
  "check_run",
  "check_suite",
  "workflow_run",
];
export const requiredPermissions = {
  metadata: "read",
  issues: "write",
  pull_requests: "write",
  contents: "write",
  actions: "write",
  checks: "read",
} as const;

export function installationProblems(
  installation: {
    app_slug?: string | null;
    suspended_at?: string | null;
    permissions: Record<string, string | undefined>;
    events: string[];
  },
  hook: { url?: string; content_type?: string; insecure_ssl?: string | number },
  webhookPath: string,
  proxy?: string,
): string[] {
  const errors: string[] = [];
  if (installation.app_slug !== BOT_NAME)
    errors.push("Check APP_ID. The installed app slug must be " + BOT_NAME + ".");
  if (installation.suspended_at) errors.push("The installation is suspended.");
  for (const event of requiredEvents) {
    if (!installation.events.includes(event)) errors.push("Subscribe to " + event + ".");
  }
  for (const [name, level] of Object.entries(requiredPermissions)) {
    const given = installation.permissions[name];
    if (given !== "write" && given !== level)
      errors.push("Grant " + name + " " + level + " access and accept the permissions update.");
  }
  try {
    const url = new URL(hook.url ?? "");
    if (url.protocol !== "https:") errors.push("Use HTTPS for webhooks.");
    if (proxy ? hook.url !== proxy : url.pathname !== webhookPath)
      errors.push(
        "The configured webhook URL does not match the webhook path or development proxy.",
      );
  } catch {
    errors.push("Set the app webhook URL.");
  }
  if (hook.content_type !== "json") errors.push("Use JSON for webhook deliveries.");
  if (String(hook.insecure_ssl) === "1") errors.push("Enable webhook SSL verification.");
  return errors;
}
