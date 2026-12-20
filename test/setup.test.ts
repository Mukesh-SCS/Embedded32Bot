import { test, expect } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { validateEnvironment } from "../src/environment.js";
import { installationProblems, requiredPermissions, requiredEvents } from "../src/installation.js";

test("startup rejects incomplete credentials, public defaults, and production proxying", () => {
  const env = { APP_ID: "123", WEBHOOK_SECRET: "example-only", PRIVATE_KEY: "invalid" };
  expect(() => validateEnvironment({})).toThrow(/APP_ID/);
  expect(() => validateEnvironment({ ...env, WEBHOOK_SECRET: "development" })).toThrow(
    /WEBHOOK_SECRET/,
  );
  expect(() => validateEnvironment({ ...env, WEBHOOK_SECRET: "" })).toThrow(/WEBHOOK_SECRET/);
  expect(() =>
    validateEnvironment({
      ...env,
      NODE_ENV: "production",
      WEBHOOK_PROXY_URL: "https://example.org",
    }),
  ).toThrow(/WEBHOOK_PROXY_URL/);
  expect(() => validateEnvironment(env)).toThrow(/RSA/);
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ format: "pem", type: "pkcs1" }).toString();
  const validated = validateEnvironment({ ...env, PRIVATE_KEY: pem.replaceAll("\n", "\\n") });
  expect(validated.WEBHOOK_PATH).toBe("/api/github/webhooks");
  expect(validated.PRIVATE_KEY).toBe(pem);
});
test("doctor finds missing event subscriptions, scopes and a wrong webhook URL", () => {
  const path = "/api/github/webhooks";
  const hook = { url: "https://example.org" + path, content_type: "json" };
  const installation = {
    app_slug: "embedded32bot",
    permissions: requiredPermissions,
    events: requiredEvents,
  };
  expect(installationProblems(installation, hook, path)).toEqual([]);
  const problems = installationProblems(
    {
      ...installation,
      events: requiredEvents.filter((e) => e !== "workflow_run"),
      permissions: { ...requiredPermissions, actions: "read" },
    },
    { ...hook, url: "https://example.org/health" },
    path,
  );
  expect(problems.join(" ")).toMatch(/workflow_run/);
  expect(problems.join(" ")).toMatch(/actions write/);
  expect(problems.join(" ")).toMatch(/webhook/);
});
