import { ProbotOctokit } from "probot";
import { TARGET_OWNER, TARGET_REPOSITORY } from "./config.js";
import { githubErrorFields } from "./github/errors.js";
import { analyzePullRequest, renderStatusSnapshot } from "./services/pr-analysis.js";

const arg = process.argv[2] ?? "";
if (!/^[1-9]\d{0,8}$/.test(arg) || process.argv.length !== 3) {
  console.error("Usage: npm run preview -- 66");
  process.exitCode = 1;
} else {
  const client = new ProbotOctokit({
    authStrategy: undefined,
    retry: { enabled: false },
    request: { timeout: 20000 },
  });
  client.hook.before("request", (options) => {
    if (options.method !== "GET") throw new Error("Preview allows GET only.");
  });
  try {
    const analysis = await analyzePullRequest(client, {
      owner: TARGET_OWNER,
      repo: TARGET_REPOSITORY,
      pull_number: Number(arg),
    });
    console.log(renderStatusSnapshot(analysis));
    console.log(
      "\nPublic preview only. Reviewer roles may require GitHub App access. No changes made.",
    );
  } catch (error) {
    const { github_status, message } = githubErrorFields(error);
    console.error(
      "Could not read the public PR. Check the number, connectivity, and GitHub API limits.",
      github_status ?? "",
      message,
    );
    process.exitCode = 1;
  }
}
