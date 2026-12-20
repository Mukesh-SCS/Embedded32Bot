import { run } from "probot";
import { loadEnvironment } from "./environment.js";
import app from "./index.js";

// Fail before binding a public port if GitHub credentials are incomplete.
const env = loadEnvironment();
await run(app, { env });
