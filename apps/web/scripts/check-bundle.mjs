// REQ-102: the JavaScript a first visit downloads before anything renders
// (the entry script and the modules index.html preloads) SHOULD stay under
// 250 KB gzipped. Runs after `vite build`; prints the size and fails the
// build when it is over, so a large new dependency is noticed in CI.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const BUDGET = 250 * 1000;
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const html = readFileSync(join(dist, "index.html"), "utf8");

// <script type="module" src="…"> and <link rel="modulepreload" href="…">
const files = [
  ...html.matchAll(/<script[^>]*\stype="module"[^>]*\ssrc="([^"]+)"/g),
  ...html.matchAll(/<link[^>]*\srel="modulepreload"[^>]*\shref="([^"]+)"/g),
].map((match) => match[1].replace(/^\//, ""));

if (files.length === 0) {
  console.error("check-bundle: found no scripts in dist/index.html");
  process.exit(1);
}

let total = 0;
for (const file of new Set(files)) {
  total += gzipSync(readFileSync(join(dist, file)), { level: 9 }).length;
}

const kb = (bytes) => `${(bytes / 1000).toFixed(1)} KB`;
const line = `Initial JavaScript: ${kb(total)} gzipped (budget ${kb(BUDGET)}, REQ-102)`;
if (total > BUDGET) {
  console.error(`${line}: over budget`);
  process.exit(1);
}
console.log(line);
