// Build the updater manifest from the signed bundles in a directory.
// Usage: node scripts/latest-json.mjs <dir> <tag>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, tag] = process.argv.slice(2);
const base = `https://github.com/Ubik0914/illust-releases/releases/download/${tag}`;
const files = readdirSync(dir);

const targets = [
  [".AppImage", ["linux-x86_64", "linux-x86_64-appimage"]],
  [".deb", ["linux-x86_64-deb"]],
  [".rpm", ["linux-x86_64-rpm"]],
  ["-setup.exe", ["windows-x86_64", "windows-x86_64-nsis"]],
  [".msi", ["windows-x86_64-msi"]],
  [".app.tar.gz", ["darwin-x86_64", "darwin-aarch64"]],
];

const platforms = {};
for (const [suffix, keys] of targets) {
  const file = files.find((f) => f.endsWith(suffix));
  if (!file || !files.includes(`${file}.sig`)) throw new Error(`missing signed bundle: *${suffix}`);
  const signature = readFileSync(join(dir, `${file}.sig`), "utf8").trim();
  for (const key of keys) platforms[key] = { signature, url: `${base}/${encodeURIComponent(file)}` };
}

const manifest = { version: tag.replace(/^v/, ""), pub_date: new Date().toISOString(), platforms };
writeFileSync(join(dir, "latest.json"), JSON.stringify(manifest, null, 2));
