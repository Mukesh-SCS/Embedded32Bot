import { BOT_MENTION, STATUS_COMMENT_MARKER, TARGET_OWNER, TARGET_REPOSITORY } from "../config.js";
import {
  createIssueComment,
  findStatusComment,
  listIssueComments,
  updateIssueComment,
} from "../github/comments.js";
import type { GitHubClient, RepoRef } from "../github/client.js";
import { listPrWorkflows } from "../github/actions.js";
import { listCheckRuns, verifiedChecks } from "../github/checks.js";
import { addIssueLabels, listIssueLabels, removeIssueLabel } from "../github/labels.js";
import { getCollaboratorPermission } from "../github/permissions.js";
import { getPullRequest, listPullRequestFiles } from "../github/pull-requests.js";
import {
  isBotLogin,
  listPullReviews,
  summarizeReviews,
  type ReviewerPermission,
} from "../github/reviews.js";
import {
  classifyPullRequest,
  isDependabot,
  type Classification,
} from "../policy/classification.js";
import { diffBotLabels, statusLabelForState } from "../policy/label-sync.js";
import { isBotManagedLabel, riskLabel, type StructuredLabel } from "../policy/labels.js";
import { evaluateMerge, type CheckSummary, type MergeDecision } from "../policy/merge.js";
import { formatRequiredCheckState } from "../policy/required-checks.js";
import { validatePrTemplate, type TemplateSectionResult } from "../policy/pr-template.js";

export type PullAnalysis = {
  pull: Awaited<ReturnType<typeof getPullRequest>>;
  classification: Classification;
  template: TemplateSectionResult[];
  checks: CheckSummary;
  reviews: ReturnType<typeof summarizeReviews>;
  mergeDecision: MergeDecision;
  labels: string[];
};

export async function analyzePullRequest(
  octokit: GitHubClient,
  target: RepoRef & { pull_number: number },
): Promise<PullAnalysis> {
  const pull = await getPullRequest(octokit, target);
  const open = pull.state === "open" && !pull.merged;
  const [files, checkRuns, workflows, pullReviews] = await Promise.all([
    listPullRequestFiles(octokit, target),
    open
      ? listCheckRuns(octokit, { owner: target.owner, repo: target.repo, ref: pull.headSha })
      : [],
    open ? listPrWorkflows(octokit, target, pull) : [],
    open ? listPullReviews(octokit, target) : [],
  ]);
  const classification = classifyPullRequest(files, pull);
  const template = validatePrTemplate(pull.body);
  const checks = verifiedChecks(checkRuns, workflows, pull.headSha);
  const others = pullReviews.filter(
    (r) => r.userLogin.toLowerCase() !== pull.authorLogin.toLowerCase(),
  );
  const permissions = await loadReviewerPermissions(octokit, target, others);
  const reviews = summarizeReviews(others, pull.headSha, permissions);
  const mergeDecision = evaluateMerge({
    state: pull.state,
    draft: pull.draft,
    merged: pull.merged,
    mergeable: pull.mergeable,
    mergeableState: pull.mergeableState,
    baseBranch: pull.baseBranch,
    headSha: pull.headSha,
    trustedApprovals: reviews.trustedApprovals,
    changesRequested: reviews.changesRequested,
    staleApprovals: reviews.staleApprovals,
    checks,
    labels: pull.labels,
    risk: classification.risk,
  });

  return {
    pull,
    classification,
    template,
    checks,
    reviews,
    mergeDecision,
    labels: pull.labels,
  };
}

export async function syncBotLabels(
  octokit: GitHubClient,
  target: RepoRef & { issue_number: number },
  analysis: PullAnalysis,
): Promise<string[]> {
  const current = await listIssueLabels(octokit, target);
  const currentBot = current.filter((label) => isBotManagedLabel(label));
  const human = current.filter((label) => !isBotManagedLabel(label));
  const desired = desiredBotLabels(analysis, current).filter(isBotManagedLabel);
  const { add, remove } = diffBotLabels(currentBot, desired);

  if (add.length > 0) {
    await addIssueLabels(octokit, {
      owner: target.owner,
      repo: target.repo,
      issue_number: target.issue_number,
      labels: add,
    });
  }
  for (const name of remove) {
    await removeIssueLabel(octokit, {
      owner: target.owner,
      repo: target.repo,
      issue_number: target.issue_number,
      name,
    });
  }

  return [...human, ...desired].sort();
}

export async function upsertStatusComment(
  octokit: GitHubClient,
  target: RepoRef & { issue_number: number },
  analysis: PullAnalysis,
): Promise<"created" | "updated"> {
  const comments = await listIssueComments(octokit, target);
  const existing = findStatusComment(comments);
  const body = renderStatusComment(analysis);
  if (existing) {
    if (existing.body === body) {
      return "updated";
    }
    await updateIssueComment(octokit, {
      owner: target.owner,
      repo: target.repo,
      comment_id: existing.id,
      body,
    });
    return "updated";
  }
  await createIssueComment(octokit, {
    owner: target.owner,
    repo: target.repo,
    issue_number: target.issue_number,
    body,
  });
  return "created";
}

export async function refreshPullRequest(
  octokit: GitHubClient,
  target: RepoRef & { pull_number: number },
): Promise<PullAnalysis>;
export async function refreshPullRequest(
  octokit: GitHubClient,
  target: RepoRef & { pull_number: number },
  sha: string | undefined,
): Promise<PullAnalysis | undefined>;
export async function refreshPullRequest(
  octokit: GitHubClient,
  target: RepoRef & { pull_number: number },
  expectedSha?: string,
): Promise<PullAnalysis | undefined> {
  const analysis = await analyzePullRequest(octokit, target);
  if (expectedSha && (analysis.pull.headSha !== expectedSha || analysis.pull.state !== "open"))
    return;
  const labels = await syncBotLabels(
    octokit,
    { ...target, issue_number: target.pull_number },
    analysis,
  );
  const next = { ...analysis, labels };
  await upsertStatusComment(octokit, { ...target, issue_number: target.pull_number }, next);
  return next;
}

export function desiredBotLabels(analysis: PullAnalysis, current: readonly string[]): string[] {
  const labels = new Set<string>(analysis.classification.areas);
  if (analysis.classification.type) {
    labels.add(analysis.classification.type);
  }
  labels.add(riskLabel(analysis.classification.risk));
  if (analysis.classification.release) {
    labels.add(analysis.classification.release);
  }
  if (isDependabot(analysis.pull)) {
    labels.add("dependencies");
  }
  if (!analysis.pull.merged && analysis.pull.state === "open") {
    if (!current.some((name) => name.toLowerCase() === "status: blocked")) {
      labels.add(
        statusLabelForState({
          blocked: false,
          changesRequested: analysis.reviews.changesRequested,
          checks: analysis.checks,
          mergeDecision: analysis.mergeDecision,
        }),
      );
    }
  }
  return [...labels] as StructuredLabel[];
}

export function renderStatusComment(analysis: PullAnalysis): string {
  return [STATUS_COMMENT_MARKER, renderSummary(analysis, true)].join("\n");
}

export function renderStatusSnapshot(analysis: PullAnalysis): string {
  return renderSummary(analysis, false);
}

function renderSummary(analysis: PullAnalysis, sticky: boolean): string {
  const { pull, classification, checks, mergeDecision, reviews, template } = analysis;
  const root = "https://github.com/" + TARGET_OWNER + "/" + TARGET_REPOSITORY;
  const sha = pull.headSha.slice(0, 12);
  const title = sticky ? "### Embedded32Bot" : "### Embedded32Bot status";
  if (pull.merged || pull.state !== "open") {
    return [
      title,
      "",
      `**PR #${pull.number} · ${pull.merged ? "Merged" : "Closed"}** · \`${sha}\``,
    ].join("\n");
  }
  const missing = template.filter((s) => !s.hasContent).map((s) => s.name);
  const counts = checks.required.filter((c) => c.state === "passed").length;
  const outcome = pull.draft ? "Draft" : mergeDecision.allowed ? "READY" : "NOT READY";
  const summary = [
    title,
    "",
    `**PR #${pull.number} · ${outcome}** · [\`${sha}\`](${root}/pull/${pull.number}/commits/${pull.headSha})`,
    "",
    `**${counts}/${checks.required.length} checks passed** · **${reviews.trustedApprovals} trusted approval${reviews.trustedApprovals === 1 ? "" : "s"}** · **${classification.risk} risk**`,
    "",
    [...classification.areas, classification.type, classification.release]
      .filter(Boolean)
      .map((x) => "`" + x + "`")
      .join(" "),
  ];
  summary.push("", "| Required job | Result |", "| --- | --- |");
  for (const check of checks.required) {
    const label = check.runId ? `[${check.name}](${root}/actions/runs/${check.runId})` : check.name;
    summary.push(`| ${label} | ${formatRequiredCheckState(check.state)} |`);
  }
  const blockers = mergeDecision.reasons.filter(
    (r) => !r.startsWith("required check ") && r !== "required trusted review missing",
  );
  if (checks.workflowFailures?.length || checks.required.some((c) => c.state === "failed"))
    blockers.push(
      "Inspect failed runs above. After fixing a transient problem, someone with write access can use `@embedded32bot rerun-ci`.",
    );
  if (checks.required.some((c) => c.state === "missing"))
    blockers.push(
      "Check the [PR checks](" +
        root +
        "/pull/" +
        pull.number +
        "/checks) and GitHub App permissions for Actions and Checks.",
    );
  if (checks.required.some((c) => c.state === "pending")) blockers.push("Wait for CI to finish.");
  if (reviews.untrustedApprovals && !reviews.trustedApprovals)
    blockers.push("An external approval cannot satisfy the review requirement.");
  if (!reviews.trustedApprovals)
    blockers.push(
      "A different contributor with write access or higher must approve this revision.",
    );
  if (!mergeDecision.allowed)
    summary.push("", "**Before merging**", ...blockers.map((b) => "- " + b));
  else
    summary.push(
      "",
      "A maintainer can post `" + BOT_MENTION + " merge " + sha + "` to merge this revision.",
    );
  if (missing.length && !isDependabot(pull))
    summary.push("", "**Template suggestions** (advisory)", "", missing.join(" · "));
  summary.push(
    "",
    "Use `" + BOT_MENTION + " help` for commands or `" + BOT_MENTION + " recheck` to refresh.",
  );
  return summary.join("\n");
}

async function loadReviewerPermissions(
  octokit: GitHubClient,
  target: RepoRef,
  reviews: readonly { userLogin: string; state: string }[],
): Promise<Map<string, ReviewerPermission>> {
  const permissions = new Map<string, ReviewerPermission>();
  const logins = [
    ...new Set(
      reviews
        .filter((r) => r.state === "APPROVED" || r.state === "CHANGES_REQUESTED")
        .map((review) => review.userLogin)
        .filter((login) => login && !isBotLogin(login)),
    ),
  ];
  for (const username of logins) {
    permissions.set(
      username,
      await getCollaboratorPermission(octokit, {
        owner: target.owner,
        repo: target.repo,
        username,
      }),
    );
  }
  return permissions;
}
