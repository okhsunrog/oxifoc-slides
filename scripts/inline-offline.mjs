// Fold an `OFFLINE=1 slidev build` into one HTML file that opens from file://.
// Usage: bun scripts/inline-offline.mjs <build dir> <out dir>
//
// Browsers refuse module scripts and wasm fetches from file://, so the JS and
// CSS go inline. The wasm is already a data URL (see offlineBundle in
// vite.config.ts); images from public/ are not processed by Vite, so their
// URLs are swapped for data URLs here.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";

const [buildDir, outDir] = process.argv.slice(2).map((p) => resolve(p));
if (!buildDir || !outDir) throw new Error("usage: inline-offline.mjs <build dir> <out dir>");

const mime = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

let html = await readFile(join(buildDir, "index.html"), "utf8");

function only(re, what) {
  const found = [...html.matchAll(re)];
  if (found.length !== 1) throw new Error(`expected one ${what}, found ${found.length}`);
  return found[0];
}
const script = only(
  /<script type="module" crossorigin src="\.\/(assets\/[^"]+\.js)"><\/script>/g,
  "script",
);
const style = only(
  /<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">/g,
  "stylesheet",
);

let js = await readFile(join(buildDir, script[1]), "utf8");
const css = await readFile(join(buildDir, style[1]), "utf8");

// Slidev preloads each slide's `images` by prefixing the base to the path,
// which would mangle a data URL. Everything is inline, so drop the lists.
js = js.replace(/images:\[(?:`\/talk\/[^`]+`,?)+\]/g, "images:[]");

// public/talk images in templates: `new URL("../talk/x", import.meta.url).href`.
const talkDir = join(buildDir, "talk");
for (const name of await readdir(talkDir)) {
  const type = mime[extname(name)];
  if (!type) continue;
  const data = `data:${type};base64,${(await readFile(join(talkDir, name))).toString("base64")}`;
  const esc = name.replace(/[.]/g, "\\.");
  js = js.replace(
    new RegExp(`new URL\\(\`\\.\\./talk/${esc}\`,import\\.meta\\.url\\)\\.href`, "g"),
    () => `\`${data}\``,
  );
  if (js.includes(`talk/${name}`)) throw new Error(`unhandled reference to talk/${name}`);
}
if (js.includes("./assets/")) throw new Error("the bundle still references ./assets/");

// Keep the inline script from closing early or entering the parser's
// script-escaped state. Both sequences can only occur inside strings here.
js = js.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");

html = html
  .replace(/<link rel="preload" as="image" href="[^"]*">\n?/g, "")
  .replace(/<link rel="icon" href="[^"]*">/, '<link rel="icon" href="data:,">');
if (/(?:src|href)="(?!data:)/.test(html.replace(style[0], "").replace(script[0], "")))
  throw new Error("index.html loads a file the script does not inline");
html = html
  .replace(style[0], () => `<style>${css}</style>`)
  .replace(script[0], () => `<script type="module">${js}</script>`);

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
const out = join(outDir, "oxifoc-slides.html");
await writeFile(out, html);
console.log(`${out}: ${(Buffer.byteLength(html) / 1048576).toFixed(1)} MiB`);
