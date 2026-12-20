import { existsSync } from "node:fs";
import { createPrivateKey } from "node:crypto";
import { getPrivateKey } from "@probot/get-private-key";

export function validateEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (!/^[1-9]\d*$/.test(env.APP_ID ?? "") || !Number.isSafeInteger(Number(env.APP_ID)))
    throw new Error("Set APP_ID to the numeric GitHub App ID.");
  if (!env.WEBHOOK_SECRET?.trim() || env.WEBHOOK_SECRET.trim() === "development")
    throw new Error("Set a private WEBHOOK_SECRET matching the GitHub App.");
  if (env.NODE_ENV === "production" && env.WEBHOOK_PROXY_URL)
    throw new Error("Remove WEBHOOK_PROXY_URL in production.");
  if (env.GHE_HOST) throw new Error("This app only targets github.com. Unset GHE_HOST.");
  if (!env.PRIVATE_KEY && !env.PRIVATE_KEY_PATH)
    throw new Error("Set PRIVATE_KEY or PRIVATE_KEY_PATH for the GitHub App.");
  try {
    const key = getPrivateKey({ env });
    if (!key || createPrivateKey(key).asymmetricKeyType !== "rsa") throw new Error();
    return {
      ...env,
      PRIVATE_KEY: key.toString(),
      WEBHOOK_PATH: env.WEBHOOK_PATH || "/api/github/webhooks",
    };
  } catch {
    throw new Error(
      "Could not load the GitHub App RSA key. Check PRIVATE_KEY or PRIVATE_KEY_PATH.",
    );
  }
}

export function loadEnvironment(): NodeJS.ProcessEnv {
  if (existsSync(".env")) process.loadEnvFile(".env");
  return validateEnvironment(process.env);
}
