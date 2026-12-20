import { createHmac, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { test, expect } from "vitest";
import nock from "nock";
import { issueCommentCreated } from "./fixtures/issue-comment.js";
import { captureMutations, nockAnalysis } from "./helpers/github.js";
import { createTestProbot } from "./helpers/probot.js";

test("signed HTTP status command reaches the handler, invalid signature is refused", async () => {
  const secret = randomBytes(32).toString("hex");
  const probot = await createTestProbot(secret);
  const handler = await probot.getNodeMiddleware();
  const server = createServer((req, res) => {
    void handler(req, res);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No HTTP listener");
    nock.disableNetConnect();
    nock.enableNetConnect(/^127\.0\.0\.1/);
    nockAnalysis();
    const changes = captureMutations();
    const body = JSON.stringify(issueCommentCreated({ body: "@embedded32bot status" }));
    const send = (key: string) =>
      fetch("http://127.0.0.1:" + address.port + "/api/github/webhooks", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-github-event": "issue_comment",
          "x-github-delivery": "test-webhook",
          "x-hub-signature-256": "sha256=" + createHmac("sha256", key).update(body).digest("hex"),
        },
      });
    const rejected = await send("wrong");
    expect(rejected.ok).toBe(false);
    expect(changes.commentCreates).toBe(0);
    const valid = await send(secret);
    expect(valid.ok).toBe(true);
    expect(changes.commentCreates).toBe(1);
    expect(changes.comments[0]).toContain("Embedded32Bot status");
  } finally {
    nock.cleanAll();
    nock.enableNetConnect();
    server.close();
    server.closeAllConnections();
  }
});
