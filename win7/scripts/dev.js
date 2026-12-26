// Development launcher for the Electron 22 (Windows 7) shell — the Electron equivalent of
// `pnpm tauri dev`:
//   1. starts Next.js `next dev` on port 3000 (or reuses an existing server on that port)
//   2. builds the Rust sidecar with Rust 1.77.2 (incremental, fast after the first build)
//   3. opens the Electron window loading http://localhost:3000 so frontend edits hot-reload
// Closing the Electron window stops the Next.js dev server (only if this script started it).
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");

const win7Dir = path.join(__dirname, "..");
const repoRoot = path.join(win7Dir, "..");
const devUrl = process.env.GYM_DEV_URL || "http://localhost:3000";
const devPort = new URL(devUrl).port || "3000";

const env = { ...process.env };
// Make sure rustup's cargo is on PATH even in terminals opened before Rust was installed.
const cargoBin = path.join(os.homedir(), ".cargo", "bin");
if (fs.existsSync(cargoBin)) env.PATH = cargoBin + path.delimiter + (env.PATH || "");
// Never let Electron inherit ELECTRON_RUN_AS_NODE=1 (it would run as plain Node).
delete env.ELECTRON_RUN_AS_NODE;

function isServerUp() {
  return new Promise((resolve) => {
    const req = http.get(devUrl, (res) => {
      res.resume();
      resolve(true);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function killTree(child) {
  if (!child || child.exitCode !== null || child.pid == null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      child.kill("SIGTERM");
    } catch (_) {}
  }
}

async function main() {
  let nextChild = null;
  if (await isServerUp()) {
    console.log("Dev server already running at " + devUrl + " — reusing it.");
  } else {
    const nextBin = path.join(repoRoot, "node_modules", "next", "dist", "bin", "next");
    if (!fs.existsSync(nextBin)) {
      console.error("Next.js not found at " + nextBin + ". Run `pnpm install` in the project root first.");
      process.exit(1);
    }
    console.log("Starting Next.js dev server on port " + devPort + " ...");
    nextChild = spawn(process.execPath, [nextBin, "dev", "-p", String(devPort)], {
      cwd: repoRoot,
      stdio: "inherit",
      env: env,
    });
    nextChild.on("exit", (code) => {
      if (code !== null && code !== 0 && !shuttingDown) {
        console.error("Next.js dev server exited with code " + code);
      }
    });

    const deadline = Date.now() + 120000;
    while (!(await isServerUp())) {
      if (Date.now() > deadline) {
        console.error("Timed out waiting for the Next.js dev server on " + devUrl);
        killTree(nextChild);
        process.exit(1);
      }
      await sleep(500);
    }
  }

  // Build the Rust sidecar (fast no-op if sources are unchanged).
  const buildResult = spawnSync(process.execPath, [path.join(__dirname, "build-sidecar.js"), "x64"], {
    cwd: win7Dir,
    stdio: "inherit",
    env: env,
  });
  if (buildResult.status !== 0) {
    killTree(nextChild);
    process.exit(buildResult.status || 1);
  }

  console.log("Starting Electron 22 (loading " + devUrl + ") ...");
  const electronBin = require("electron");
  const electronArgs = [win7Dir];
  if (process.env.GYM_NO_SANDBOX === "1") electronArgs.push("--no-sandbox");
  const electronChild = spawn(electronBin, electronArgs, {
    cwd: win7Dir,
    stdio: "inherit",
    env: { ...env, GYM_DEV_URL: devUrl },
  });

  let shuttingDown = false;
  function shutdown(code) {
    if (shuttingDown) return;
    shuttingDown = true;
    killTree(electronChild);
    killTree(nextChild);
    process.exit(code || 0);
  }

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));
  electronChild.on("exit", (code) => shutdown(code || 0));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
