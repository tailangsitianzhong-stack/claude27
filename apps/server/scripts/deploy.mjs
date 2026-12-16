// 公開: 画面をビルドし、その中身(apps/web/dist)を Worker に埋め込んでから wrangler deploy する。
// 画面を Worker の中に入れるのは、Cloudflare の「静的アセットのアップロード」を使わずに、API トークンだけで公開できるようにするため。
// 使い方: npm run deploy(リポジトリのルートで)
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");
const dist = join(root, "apps/web/dist");
const out = join(here, "../src/assets.generated.ts");
const stub = readFileSync(out, "utf8");

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2" };
const TEXT = /^(text\/|application\/json|image\/svg)/;

function walk(dir) {
  return readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
}

try {
  execFileSync("npm", ["run", "build", "-w", "@kantai/web"], { cwd: root, stdio: "inherit" });
  const assets = {};
  for (const f of walk(dist)) {
    const ext = f.slice(f.lastIndexOf("."));
    const type = TYPES[ext] ?? "application/octet-stream";
    const buf = readFileSync(f);
    assets["/" + relative(dist, f).split("\\").join("/")] = TEXT.test(type) ? { type, body: buf.toString("utf8") } : { type, body: buf.toString("base64"), base64: true };
  }
  writeFileSync(out, `// 自動生成(公開のときだけ)\nexport const ASSETS: Record<string, { type: string; body: string; base64?: true }> = ${JSON.stringify(assets)};\n`);
  console.log(`画面を埋め込みました: ${Object.keys(assets).join(", ")}`);
  execFileSync("npx", ["wrangler", "deploy", ...process.argv.slice(2)], { cwd: join(here, ".."), stdio: "inherit" });
} finally {
  writeFileSync(out, stub);
}
