#!/usr/bin/env node
/** Export only manually approved online token prices for native app access gates. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = join(root, "src/data/billing-tool-access-approvals.json");
const targetPath = join(root, "apps/shared/token-access-tools.json");
const registry = JSON.parse(await readFile(sourcePath, "utf8"));

if (!registry || typeof registry.pricingVersion !== "string" || !Array.isArray(registry.profiles)) {
  throw new Error("The manually approved token-price registry has an unexpected shape.");
}

const toolIdPattern = /^[a-z0-9][a-z0-9-]{0,119}$/i;
const unitLabelPattern = /^[a-z][a-z0-9 -]{0,39}$/;
const toolIds = registry.profiles
  .filter((entry) => entry?.adFreeAccessEnabled === true)
  .map((entry) => {
    if (!toolIdPattern.test(entry.toolId) ||
        !Number.isSafeInteger(entry.subunitsPerSession) || entry.subunitsPerSession < 1 ||
        entry.subunitsPerSession > 9_000_000_000_000 ||
        typeof entry.unitLabel !== "string" || !unitLabelPattern.test(entry.unitLabel) ||
        typeof entry.billingKey !== "string" || !entry.billingKey.startsWith("local.") ||
        entry.pricingVersion !== registry.pricingVersion) {
      throw new Error("An approved token price is malformed: " + String(entry?.toolId));
    }
    return entry.toolId;
  })
  .sort();

if (toolIds.length === 0) throw new Error("Refusing to export an empty native token-access registry.");
if (new Set(toolIds).size !== toolIds.length) {
  throw new Error("Duplicate tool IDs exist in the approved token-access registry.");
}

await mkdir(dirname(targetPath), { recursive: true });
await writeFile(targetPath, JSON.stringify({
  pricingVersion: registry.pricingVersion,
  toolCount: toolIds.length,
  toolIds,
}) + "\n");
console.log("Exported " + toolIds.length + " owner-priced local tool IDs for Web/Android/iOS; token amounts remain server-side and offline eligibility remains a separate registry.");
