import { readFileSync } from "node:fs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const fail = (message) => {
  console.error(`Manual deployment gate failed: ${message}`);
  process.exitCode = 1;
};

const vercel = readJson("../vercel.json");
if (vercel.git?.deploymentEnabled !== false) {
  fail("vercel.json must set git.deploymentEnabled to false for every branch");
}

const workflow = readFileSync(new URL("../.github/workflows/build.yml", import.meta.url), "utf8");
if (!/pull_request:[\s\S]*branches:\s*\[?main/.test(workflow)) {
  fail("GitHub build workflow must validate pull requests targeting main");
}
if (!/push:[\s\S]*branches:\s*\[?main/.test(workflow)) {
  fail("GitHub build workflow must build pushes to main");
}
if (/\bvercel\s+(?:deploy|promote|rollback)\b|\brender\s+(?:deploy|services\s+update)\b|RENDER_API_KEY|VERCEL_TOKEN/i.test(workflow)) {
  fail("GitHub build workflow must not contain provider deploy commands or deployment credentials");
}

if (process.exitCode) process.exit(process.exitCode);
console.log("Manual deployment gate passed: GitHub builds only; Vercel Git auto-deploy is disabled.");
console.log("Render's live Auto-Deploy setting must still be verified Off in the Render dashboard before release.");
