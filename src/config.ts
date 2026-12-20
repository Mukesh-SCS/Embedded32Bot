export const BOT_NAME = "embedded32bot";
export const BOT_MENTION = `@${BOT_NAME}`;
export const BOT_LOGIN = `${BOT_NAME}[bot]`;

export const TARGET_OWNER = "Mukesh-SCS";
export const TARGET_REPOSITORY = "Embedded32";
export const TARGET_BASE_BRANCH = "main";

export const STATUS_COMMENT_MARKER = "<!-- embedded32bot:status -->";

export const SERVICE_NAME = "Embedded32Bot";

export function isTarget(repo: { owner: { login: string }; name: string; id?: number }): boolean {
  return (
    repo.owner.login.toLowerCase() === TARGET_OWNER.toLowerCase() &&
    repo.name.toLowerCase() === TARGET_REPOSITORY.toLowerCase() &&
    (repo.id === undefined || repo.id === 1112588423)
  );
}
