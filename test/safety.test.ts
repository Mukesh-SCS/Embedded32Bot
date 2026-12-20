import { afterEach, beforeEach, describe, expect, test } from "vitest";
import nock from "nock";
import { ProbotOctokit } from "probot";
import { getCollaboratorPermission } from "../src/github/permissions.js";
import { PR_WORKFLOWS, listPrWorkflows, type WorkflowRun } from "../src/github/actions.js";
import { verifiedChecks } from "../src/github/checks.js";
import { getPullRequest, mergePullRequest } from "../src/github/pull-requests.js";
import { evaluateChecks } from "../src/policy/required-checks.js";
import { classifyPathAreas } from "../src/policy/classification.js";
import { isBotManagedLabel } from "../src/policy/labels.js";
import { parseCommand } from "../src/commands/parse.js";
import { Coordinator } from "../src/services/coordination.js";
import { HEAD_SHA, nockAnalysis, pullPayload } from "./helpers/github.js";
import { TARGET_OWNER, TARGET_REPOSITORY } from "../src/config.js";

const target = { owner: TARGET_OWNER, repo: TARGET_REPOSITORY, pull_number: 42 };
const repo = "/repos/" + target.owner + "/" + target.repo;
const api = new ProbotOctokit({
  authStrategy: undefined,
  retry: { enabled: false },
  throttle: { enabled: false },
});
const run: WorkflowRun = {
  path: PR_WORKFLOWS.ci,
  id: 55,
  suiteId: 105,
  status: "completed",
  conclusion: "success",
};
const green = {
  id: 200,
  name: "Verify (Node 20)",
  status: "completed",
  conclusion: "success",
  headSha: HEAD_SHA,
  app: "github-actions",
  appId: 15368,
  suiteId: 105,
};
describe("GitHub API decisions", () => {
  beforeEach(() => {
    nock.disableNetConnect();
  });
  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });
  test.each([
    ["write", "maintain", "maintain"],
    ["read", "triage", "triage"],
    ["write", "custom", "write"],
    ["read", "admin", "read"],
  ])("maps %s with role %s", async (permission, role_name, expected) => {
    nock("https://api.github.com")
      .get(repo + "/collaborators/tester/permission")
      .reply(200, { permission, role_name });
    expect(await getCollaboratorPermission(api, { ...target, username: "tester" })).toBe(expected);
  });
  test("requires an affirmative merge response", async () => {
    nock("https://api.github.com")
      .put(repo + "/pulls/42/merge")
      .reply(200, { merged: false });
    await expect(
      mergePullRequest(api, { ...target, sha: HEAD_SHA, merge_method: "squash" }),
    ).rejects.toThrow(/confirm/);
  });
  test("uses only the latest matching PR workflow, ignoring releases, pushes, and different PRs", async () => {
    nockAnalysis({ mockRuns: false });
    const pull = await getPullRequest(api, target);
    const { base, head } = pullPayload();
    const valid = {
      id: 10,
      event: "pull_request",
      path: PR_WORKFLOWS.ci,
      head_sha: HEAD_SHA,
      status: "completed",
      conclusion: "failure",
      check_suite_id: 105,
      pull_requests: [{ number: 42, base, head }],
    };
    const runs = [
      { ...valid, id: 11, conclusion: "success" },
      valid,
      { ...valid, id: 12, event: "push" },
      { ...valid, id: 13, path: ".github/workflows/release.yml" },
      { ...valid, id: 14, pull_requests: [{ number: 65, base, head }] },
      { ...valid, id: 15, head_sha: "another-commit" },
      { ...valid, id: 16, pull_requests: [], head_branch: head.ref, head_repository: { id: 77 } },
    ];
    nock("https://api.github.com")
      .get(repo + "/actions/runs")
      .query({ event: "pull_request", head_sha: HEAD_SHA, per_page: "100" })
      .twice()
      .reply(200, { total_count: runs.length, workflow_runs: runs });
    expect(
      (await listPrWorkflows(api, target, { ...pull, headRepoId: 12 })).map((w) => w.id),
    ).toEqual([11]);
    expect(
      (await listPrWorkflows(api, target, { ...pull, headRepoId: 77 })).map((w) => w.id),
    ).toEqual([16]);
  });
});

test.each([{ suiteId: 106 }, { app: "another" }, { appId: 1 }, { headSha: "old" }])(
  "rejects mismatched source %j",
  (wrong) => {
    expect(verifiedChecks([{ ...green, ...wrong }], [run], HEAD_SHA).required[0]?.state).toBe(
      "missing",
    );
  },
);
test("requires the correct workflow and waits for a new attempt", () => {
  expect(
    verifiedChecks([green], [{ ...run, path: PR_WORKFLOWS.codeql }], HEAD_SHA).required[0]?.state,
  ).toBe("missing");
  expect(
    verifiedChecks([green], [{ ...run, status: "in_progress", conclusion: null }], HEAD_SHA)
      .required[0]?.state,
  ).toBe("pending");
  expect(verifiedChecks([green], [run], HEAD_SHA).required[0]?.state).toBe("passed");
});
test.each([null, "skipped", "neutral", "cancelled", "unexpected"])(
  "required job cannot pass on %s",
  (conclusion) => {
    expect(evaluateChecks([{ ...green, conclusion }]).required[0]?.state).toBe("failed");
  },
);
test("an unsuccessful parent workflow still blocks green jobs", () => {
  const runs = ["Verify (Node 20)", "Verify (Node 22)", "Verify (Windows, Node 20)"].map(
    (name) => ({ ...green, name }),
  );
  expect(
    verifiedChecks(runs, [{ ...run, conclusion: "failure" }], HEAD_SHA).workflowFailures,
  ).toEqual([run.path]);
});
test("protects custom, unrelated and manually blocked labels", () => {
  expect(
    ["area: custom", "type: external", "status: blocked", "good first issue"].some(
      isBotManagedLabel,
    ),
  ).toBe(false);
  expect(classifyPathAreas("apps/site/public/vehicle-lab.html")).toEqual([
    "area: docs",
    "area: labs",
  ]);
  expect(classifyPathAreas("apps/demo/src/index.ts")).toContain("area: labs");
});
test("accepts explicit retry aliases and rejects quoted or multiple commands", () => {
  expect(parseCommand("@Embedded32Bot[bot] retry")?.name).toBe("rerun-ci");
  expect(parseCommand("> @embedded32bot merge")).toBeUndefined();
  expect(parseCommand("@embedded32bot help\n@embedded32bot merge")).toBeUndefined();
});
test("serializes work on one PR and recovers after failed deliveries", async () => {
  const coordinator = new Coordinator();
  const order: number[] = [];
  const first = coordinator.run(8, async () => {
    order.push(1);
    await Promise.resolve();
    order.push(2);
    throw new Error("test");
  });
  const second = coordinator.run(8, async () => {
    order.push(3);
  });
  await expect(first).rejects.toThrow("test");
  await second;
  expect(order).toEqual([1, 2, 3]);
  await expect(
    coordinator.once("a", async () => {
      throw new Error("retry");
    }),
  ).rejects.toThrow("retry");
  await coordinator.once("a", async () => {
    order.push(4);
  });
  expect(order).toEqual([1, 2, 3, 4]);
});
