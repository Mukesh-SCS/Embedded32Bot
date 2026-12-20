import { createProbot } from "probot";
import { TARGET_OWNER, TARGET_REPOSITORY } from "./config.js";
import { loadEnvironment } from "./environment.js";
import { githubErrorFields } from "./github/errors.js";
import { installationProblems } from "./installation.js";

const env = loadEnvironment();
try {
  const app = createProbot({ env, overrides: { logLevel: "fatal" } });
  const client = await app.auth();
  const { data: installation } = await client.rest.apps.getRepoInstallation({
    owner: TARGET_OWNER,
    repo: TARGET_REPOSITORY,
  });
  const { data: hook } = await client.rest.apps.getWebhookConfigForApp();
  const problems = installationProblems(
    installation,
    hook,
    env.WEBHOOK_PATH!,
    env.WEBHOOK_PROXY_URL,
  );
  if (problems.length) {
    for (const problem of problems) console.error("- " + problem);
    process.exitCode = 1;
  } else {
    console.log(
      "App authentication, installation, events, permissions and webhook path look correct for Mukesh-SCS/Embedded32.",
    );
    console.log(
      "Check the host and shared secret by posting a new @embedded32bot status comment on a test PR.",
    );
  }
} catch (error) {
  const { github_status } = githubErrorFields(error);
  console.error(
    "Could not verify the app on Mukesh-SCS/Embedded32.",
    github_status ?? "",
    github_status === 401
      ? "Check APP_ID, private key and system clock."
      : github_status === 404
        ? "Install the app on Mukesh-SCS/Embedded32 and verify access."
        : "Check network connectivity and app settings.",
  );
  process.exitCode = 1;
}
