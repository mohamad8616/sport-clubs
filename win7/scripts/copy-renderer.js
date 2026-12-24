// Copies the Next.js static export (../out, produced by `pnpm build` in the project root) into
// win7/renderer, which is what the Electron app serves through the app:// protocol.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const src = path.join(root, "..", "out");
const dest = path.join(root, "renderer");

if (!fs.existsSync(path.join(src, "index.html"))) {
  console.error("Next.js export not found at " + src);
  console.error("Run `pnpm build` in the project root first.");
  process.exit(1);
}

fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
fs.cpSync(src, dest, { recursive: true });
console.log("Renderer copied from " + src + " to " + dest);
