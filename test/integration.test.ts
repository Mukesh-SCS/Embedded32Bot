import nock from "nock";
import { afterEach, beforeEach, describe, test, expect } from "vitest";
import type { Probot } from "probot";
import { issueCommentCreated, issueCommentEvent } from "./fixtures/issue-comment.js";
import { createTestProbot } from "./helpers/probot.js";
import {
  HEAD_SHA,
  captureMutations,
  nockAnalysis,
  nockPermission,
  passingRequiredChecks,
} from "./helpers/github.js";
import { PR_WORKFLOWS } from "../src/github/actions.js";
import { STATUS_COMMENT_MARKER } from "../src/config.js";

const command = (name: string) =>
  issueCommentEvent(name, issueCommentCreated({ body: "@embedded32bot " + name }));
const approval = { user: "reviewer", state: "APPROVED", commit_id: HEAD_SHA };
describe("PR conversation", () => {
  let app: Probot;
  beforeEach(async () => {
    nock.disableNetConnect();
    app = await createTestProbot();
  });
  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });
  test("explains the three CI failures and missing approval from the PR 66 example", async () => {
    nockAnalysis({
      checks: passingRequiredChecks().map((c) =>
        c.name.startsWith("Verify") ? { ...c, conclusion: "failure" } : c,
      ),
    });
    const changes = captureMutations();
    await app.receive(command("status\r\n"));
    expect(changes.comments[0]).toContain("2/5 checks passed");
    expect(changes.comments[0]).toContain("0 trusted approvals");
    expect(changes.comments[0]).toContain("@embedded32bot rerun-ci");
    expect(changes.comments[0]).not.toContain("${");
    expect(changes.commentCreates).toBe(1);
    expect(changes.labelAdds + changes.labelRemoves + changes.commentUpdates).toBe(0);
  });
  test("one response on repeated delivery of a single comment, separate response to a new comment", async () => {
    const changes = captureMutations();
    const payload = issueCommentCreated();
    await Promise.all([
      app.receive(issueCommentEvent("a", payload)),
      app.receive(issueCommentEvent("b", payload)),
    ]);
    expect(changes.commentCreates).toBe(1);
    const next = issueCommentCreated();
    next.comment.id++;
    await app.receive(issueCommentEvent("c", next));
    expect(changes.commentCreates).toBe(2);
  });
  test("ignores mismatched sender IDs, other repositories and edited commands", async () => {
    const changes = captureMutations();
    const payload = issueCommentCreated();
    payload.sender.id++;
    await app.receive(issueCommentEvent("a", payload));
    await app.receive(issueCommentEvent("b", issueCommentCreated({ repo: "Embedded32Bot" })));
    const other = issueCommentCreated();
    await app.receive({
      ...issueCommentEvent("c", other),
      payload: { ...other, action: "edited" },
    } as never);
    expect(changes.commentCreates).toBe(0);
  });
  test("merge preview has no merge, label, or status edits, even for a ready PR", async () => {
    nockAnalysis({ reviews: [approval], pull: { labels: ["status: needs-changes"] } });
    const changes = captureMutations();
    await app.receive(command("merge --dry-run"));
    expect(changes.comments[0]).toContain("Merge preview");
    expect(changes.comments[0]).toContain("· READY");
    expect(changes.comments[0]).toContain("merge " + HEAD_SHA.slice(0, 12));
    expect(changes.commentCreates).toBe(1);
    expect(changes.labelAdds + changes.labelRemoves + changes.commentUpdates).toBe(0);
  });
  test("a pinned command on a replaced revision cannot merge", async () => {
    nockPermission("contributor", "admin");
    nockAnalysis({ reviews: [approval] });
    const changes = captureMutations();
    await app.receive(command("merge 987654abcdef"));
    expect(changes.comments[0]).toContain("no longer the PR head");
  });
  test("rejects self approval by a writer", async () => {
    nockAnalysis({ reviews: [{ ...approval, user: "contributor" }] });
    const changes = captureMutations();
    await app.receive(command("merge --dry-run"));
    expect(changes.comments[0]).toContain("0 trusted approvals");
    expect(changes.comments[0]).toContain("NOT READY");
  });
  test("a refresh preserves a manual block and custom labels", async () => {
    const labels = ["status: blocked", "type: special", "area: research"];
    nockAnalysis({ pull: { labels }, labels, reviews: [approval] });
    const changes = captureMutations();
    await app.receive(command("recheck"));
    expect(changes.labelRemoves).toBe(0);
    expect(changes.comments.find((x) => x.includes(STATUS_COMMENT_MARKER))).toContain(
      "status: blocked",
    );
  });
  test("refreshes only matching workflow completions at the current SHA", async () => {
    nockAnalysis();
    const changes = captureMutations();
    const { repository, sender, installation } = issueCommentCreated();
    function event(path: string, head_sha: string) {
      return {
        name: "workflow_run",
        id: path + head_sha,
        payload: {
          action: "completed",
          repository,
          sender,
          installation,
          workflow_run: { path, event: "pull_request", head_sha, pull_requests: [{ number: 42 }] },
        },
      } as never;
    }
    await app.receive(event(".github/workflows/release.yml", HEAD_SHA));
    await app.receive(event(PR_WORKFLOWS.ci, "old"));
    expect(changes.commentCreates + changes.labelAdds).toBe(0);
    await app.receive(event(PR_WORKFLOWS.ci, HEAD_SHA));
    expect(changes.commentCreates).toBe(1);
    expect(changes.comments[0]).toContain(STATUS_COMMENT_MARKER);
  });
});
