import { TARGET_BASE_BRANCH } from "../config.js";
import { REQUIRED_CHECK_NAMES, type RequiredCheckResult } from "./required-checks.js";
import type { RiskLevel } from "./risk.js";

export type CheckSummary = {
  passed: number;
  pending: number;
  failed: number;
  names: string[];
  required: RequiredCheckResult[];
  optionalFailed: string[];
  workflowFailures?: string[];
};

export type MergeInputs = {
  state: string;
  draft: boolean;
  merged: boolean;
  mergeable: boolean | null;
  mergeableState: string;
  baseBranch: string;
  headSha: string;
  trustedApprovals: number;
  changesRequested: boolean;
  staleApprovals: boolean;
  checks: CheckSummary;
  labels: readonly string[];
  risk: RiskLevel;
};

export type MergeDecision = {
  allowed: boolean;
  reasons: string[];
};

const MERGEABLE_STATES_OK = new Set(["clean", "unstable", "has_hooks"]);

export function evaluateMerge(input: MergeInputs): MergeDecision {
  const reasons: string[] = [];

  if (input.merged) {
    return { allowed: false, reasons: ["pull request is already merged"] };
  }
  if (input.state !== "open") {
    return { allowed: false, reasons: ["pull request is closed"] };
  }
  if (input.draft) {
    reasons.push("pull request is a draft");
  }
  if (input.baseBranch !== TARGET_BASE_BRANCH) {
    reasons.push(`base branch is \`${input.baseBranch}\`, not \`${TARGET_BASE_BRANCH}\``);
  }

  reasons.push(...mergeabilityReasons(input.mergeable, input.mergeableState));

  for (const name of REQUIRED_CHECK_NAMES) {
    const check = input.checks.required.find((c) => c.name === name);
    if (!check) {
      reasons.push(`required check missing: ${name}`);
      continue;
    }
    if (check.state === "failed") {
      reasons.push(`required check failed: ${check.name}`);
    } else if (check.state === "pending") {
      reasons.push(`required check pending: ${check.name}`);
    } else if (check.state === "missing") {
      reasons.push(`required check missing: ${check.name}`);
    }
  }

  for (const path of input.checks.workflowFailures ?? [])
    reasons.push("workflow did not succeed: `" + path + "`");
  if (input.changesRequested) {
    reasons.push("changes requested");
  }
  if (input.trustedApprovals < 1) {
    reasons.push("required trusted review missing");
  }
  if (input.staleApprovals && input.trustedApprovals < 1) {
    reasons.push("approval is stale; head SHA changed after review");
  }
  if (input.labels.some((label) => label.trim().toLowerCase() === "status: blocked")) {
    reasons.push("status: blocked");
  }
  // needs-changes is computed from live reviews. A stale bot label cannot veto a new approval.

  return { allowed: reasons.length === 0, reasons };
}

export function canAutomaticallyMerge(decision: MergeDecision, risk: RiskLevel): boolean {
  return decision.allowed && risk !== "high" && risk !== "critical";
}

function mergeabilityReasons(mergeable: boolean | null, mergeableState: string): string[] {
  const state = mergeableState.trim().toLowerCase();
  if (mergeable === null || state === "unknown" || state === "") {
    return ["mergeability is still being calculated"];
  }
  if (mergeable === false || state === "dirty") {
    return ["merge conflict"];
  }
  if (state === "behind") {
    return ["head branch is behind the base branch"];
  }
  if (state === "blocked") {
    return ["GitHub reports the pull request as blocked"];
  }
  if (state === "draft") {
    return ["GitHub reports the pull request as a draft"];
  }
  if (MERGEABLE_STATES_OK.has(state)) {
    return [];
  }
  return [`unrecognized mergeable state \`${mergeableState}\``];
}
