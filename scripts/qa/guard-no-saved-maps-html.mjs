import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const outputDir = fileURLToPath(new URL("../output/", import.meta.url));
const banned = ["maps-brothers.html", "maps-budget.html"];
let failed = false;

for (const name of banned) {
  try {
    statSync(join(outputDir, name));
    console.error(`banned maps artifact present: ${name}`);
    failed = true;
  } catch {
    // The named artifact is absent.
  }
}

function walk(dir) {
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(path);
      continue;
    }
    if (!entry.name.endsWith(".html")) continue;
    const text = readFileSync(path);
    if (text.includes(Buffer.from("AIza"))) {
      console.error(`scraped maps marker present in ${entry.name}`);
      failed = true;
    }
  }
}

walk(outputDir);

if (failed) process.exit(1);
