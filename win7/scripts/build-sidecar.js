// Builds the Rust sidecar with the Windows 7 compatible toolchain (Rust 1.77.2 is the last
// release whose MSVC standard library still supports Windows 7) and copies the exe to win7/bin.
//
// Usage: node scripts/build-sidecar.js [x64|ia32]     (default: x64)
// Environment overrides:
//   SIDECAR_TOOLCHAIN  rustup toolchain to use (default: 1.77.2)
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const sidecarDir = path.join(root, "sidecar");
const toolchain = process.env.SIDECAR_TOOLCHAIN || "1.77.2";
const arch = (process.argv[2] || process.env.SIDECAR_ARCH || "x64").toLowerCase();
const targets = { x64: "", ia32: "i686-pc-windows-msvc" };
if (!(arch in targets)) {
  console.error("Unknown arch: " + arch + " (use x64 or ia32)");
  process.exit(1);
}
const target = targets[arch];

const args = ["+" + toolchain, "build", "--release"];
if (target) args.push("--target", target);

console.log("cargo " + args.join(" ") + "  (in " + sidecarDir + ")");
const result = spawnSync("cargo", args, {
  cwd: sidecarDir,
  stdio: "inherit",
  env: process.env,
  shell: process.platform === "win32",
});
if (result.status !== 0) {
  console.error("Sidecar build failed.");
  process.exit(result.status || 1);
}

const exe = target
  ? path.join(sidecarDir, "target", target, "release", "gym-sidecar.exe")
  : path.join(sidecarDir, "target", "release", "gym-sidecar.exe");
const outDir = path.join(root, "bin");
fs.mkdirSync(outDir, { recursive: true });
fs.copyFileSync(exe, path.join(outDir, "gym-sidecar.exe"));
console.log("Sidecar (" + arch + ") copied to " + path.join(outDir, "gym-sidecar.exe"));
