# Embedded32Bot

A GitHub App for [Mukesh-SCS/Embedded32](https://github.com/Mukesh-SCS/Embedded32). It keeps a PR summary up to date, labels changed packages, explains failing checks, and lets maintainers request a merge or a revert PR.

**Keep these files in [Embedded32Bot](https://github.com/Mukesh-SCS/Embedded32Bot).** Install the running GitHub App on **Embedded32**. No bot workflow or private key belongs in the vehicle project.

## Check a PR locally

Use Node.js 22.23.2 and npm. Run these commands in the directory with this README and package.json.

```powershell
npm ci
npm test
npm run preview -- 66
```

Replace 66 with any public Embedded32 PR number. The preview uses public GitHub GET requests and prints the summary. It needs no credentials and cannot post, label, retry jobs or merge. Public rate limits apply. GitHub can restrict reviewer permission lookups. Use the installed app for the final decision.

## Update an existing installation

1. Extract the ZIP into a clean working copy of **Embedded32Bot**. The archive has the repository files at its root. Preserve your local Git history and any private configuration. Run the checks above and review the changes.
2. Push the changes to the bot repository. If main is protected, push a branch and open a PR. Check that the hosting service deploys the new commit from main. The CI workflow only builds and tests the code.
3. In [GitHub App settings](https://github.com/settings/apps), open **Embedded32Bot**. Under **Permissions & events**, confirm the table below. Enable **Workflow run** along with the other five events. Save and accept any permission update on the installation. The manifest in app.yml only supplies registration defaults.
4. Under **Install App**, confirm that **Mukesh-SCS/Embedded32** is selected. Under **General**, enable webhooks, use JSON, enable SSL verification and set the URL to your actual service origin followed by `/api/github/webhooks`. The webhook secret must match the running service.
5. Check `/health` on that service. Expect `{"status":"ok","service":"Embedded32Bot"}`. Run `npm run doctor` in a trusted shell with the app environment configured. This checks the app key, installation, permissions, subscriptions and webhook path. It cannot compare the secret stored by GitHub or prove that the host is reachable.
6. Post `@embedded32bot status` in a **new comment** on [PR #66](https://github.com/Mukesh-SCS/Embedded32/pull/66) or another test PR. Then post `@embedded32bot merge --dry-run` separately. Both commands only post a reply. Use `@embedded32bot recheck` as the author or a writer when you want the summary and labels updated.

### GitHub App settings

| Repository permission | Access         | Used for                                   |
| --------------------- | -------------- | ------------------------------------------ |
| Metadata              | Read           | Repository identity and collaborator roles |
| Checks                | Read           | Check runs                                 |
| Actions               | Read and write | Workflow runs and failed-job retries       |
| Issues                | Read and write | PR conversation replies and labels         |
| Pull requests         | Read and write | PR data, reviews and revert PRs            |
| Contents              | Read and write | Merges and revert branches                 |

Subscribe to **Issue comment**, **Pull request**, **Pull request review**, **Check run**, **Check suite** and **Workflow run**. Keep the app off the ruleset bypass list. Review workflow changes manually. GitHub may require additional permissions for operations affecting workflow files.

### Host configuration

Use your existing web service or run one Node process with a public HTTPS endpoint. The included render.yaml uses the Starter plan. Review pricing before creating any new service. An existing service can be updated in place.

| Setting        | Value                                                                        |
| -------------- | ---------------------------------------------------------------------------- |
| Build command  | `npm ci --include=dev && npm run build`                                      |
| Start command  | `npm start`                                                                  |
| Health check   | `/health`                                                                    |
| NODE_VERSION   | `22.23.2`                                                                    |
| NODE_ENV       | `production`                                                                 |
| HOST           | `0.0.0.0` on Render                                                          |
| PORT           | Supplied by the host                                                         |
| APP_ID         | Numeric App ID from GitHub                                                   |
| PRIVATE_KEY    | Complete PEM text of the GitHub App private key, including both header lines |
| WEBHOOK_SECRET | A private random value also saved in the GitHub App webhook settings         |

Keep secrets in the hosting service's environment. Leave WEBHOOK_PROXY_URL unset in production. If an existing service uses `probot run` directly, change its start command to `npm start` to enable startup validation. An npm token is unrelated to this service.

For local development only, copy .env.example to .env and fill in the required values. PRIVATE_KEY_PATH can point to a downloaded PEM file outside the checkout. Keep the key and .env private. Run `npm run doctor` and `npm run dev`. A separate development app can use a development webhook relay through WEBHOOK_PROXY_URL. Never redirect a production webhook to a public test relay.

## Commands

Post one command on a single line in the PR **Conversation** tab. Quoted text, edits, inline code-review comments, bot replies, issues, and other repositories are ignored.

| Command                                | Who can use it                   | Result                                                     |
| -------------------------------------- | -------------------------------- | ---------------------------------------------------------- |
| `@embedded32bot help`                  | Anyone                           | Command list                                               |
| `@embedded32bot status`                | Anyone                           | Snapshot with the current commit, checks and blockers      |
| `@embedded32bot merge --dry-run`       | Anyone                           | Preview the merge decision                                 |
| `@embedded32bot recheck`               | Author or write access and above | Update the summary and managed labels                      |
| `@embedded32bot rerun-ci`              | Write access and above           | Ask GitHub to retry failed jobs on the current PR revision |
| `@embedded32bot label status:blocked`  | Write access and above           | Block a merge                                              |
| `@embedded32bot label -status:blocked` | Write access and above           | Remove the manual block                                    |
| `@embedded32bot merge`                 | Maintain or admin                | Immediately merge if every requirement passes              |
| `@embedded32bot merge <sha>`           | Maintain or admin                | Require a matching 12 to 40 character commit SHA prefix    |
| `@embedded32bot revert`                | Maintain or admin                | Request a separate revert PR for a merged PR               |

For a real merge, use the exact command shown in the ready summary. A blocked request ends there. Post a new command when the PR is ready. A revert PR goes through normal review and CI.

## Merge requirements

- The PR is open, ready for review, targets main and is mergeable under GitHub rules.
- At least one **different human** with write, maintain or admin access approved the current commit. A new commit needs a fresh approval. Trusted change requests and a manual `status: blocked` label block the merge. A stale bot-generated label cannot override live reviews.
- All five required GitHub Actions jobs and their matching PR workflows succeeded on the current commit. Missing, pending, skipped, neutral or failed jobs block merging.
- A maintainer explicitly requests the merge. The bot checks again and submits the exact commit SHA. It prefers squash, then merge commit, then rebase, depending on repository settings. It never approves a PR or schedules an automatic merge.

If you are the only writer, the bot can still report status, label PRs and retry CI. Your own PR needs another trusted reviewer before the bot can merge it.

| Embedded32 workflow                     | Required jobs                                                 |
| --------------------------------------- | ------------------------------------------------------------- |
| .github/workflows/ci.yml                | Verify (Node 20), Verify (Node 22), Verify (Windows, Node 20) |
| .github/workflows/codeql.yml            | Analyze JavaScript/TypeScript                                 |
| .github/workflows/dependency-review.yml | Review dependencies                                           |

The retry command accepts only those PR workflows. It excludes push, release and deployment runs. If these workflow paths or job names change, update src/github/actions.ts, src/github/checks.ts and src/policy/required-checks.ts together. Keep GitHub's own branch rules enabled as the final enforcement layer.

## If the app stays silent

| Symptom                                           | What to check                                                                                                     |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| The bot repo CI is green but there is no reply    | Check the deployed commit and service logs. Test the health route on your actual host.                            |
| No delivery in GitHub App settings under Advanced | Confirm the target installation, active webhook and Issue comment subscription. Post a new top-level comment.     |
| Webhook returns 404                               | Send POST requests to the service's webhook path. The health route is for GET requests only.                      |
| Webhook signature rejected                        | Compare WEBHOOK_SECRET and the GitHub App webhook secret privately. Restart after any change.                     |
| GitHub API returns 401, 403 or 404                | Check APP_ID, the key, granted permissions, pending installation approvals, repository selection and rate limits. |
| A check shows MISSING                             | Look for the job on the current PR commit. Check Actions and Checks access. Use recheck after CI finishes.        |
| A delivery timed out or the host restarted        | Inspect the PR first. Avoid replaying a merge, revert or retry command blindly.                                   |

The app serializes updates per PR and remembers up to 2,048 recent command IDs in memory. Use one active instance. A restart clears this history. Only a summary posted by `embedded32bot[bot]` with its status marker is updated automatically. The bot never runs code from the PR.

## Development checks

```powershell
npm ci
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Tests use simulated GitHub API responses and local signed HTTP requests. No personal token, GitHub App key or live merge is needed for this suite.

## License

Apache License 2.0. See [LICENSE](LICENSE).
