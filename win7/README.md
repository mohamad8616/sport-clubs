# Gym Manager for Windows 7

A separate desktop shell for Windows 7 (and 8 / 8.1) machines, built with **Electron 22.3.27** — the
last Electron release that supports Windows 7. It reuses the unchanged screens (`out/`, the Next.js
static export) and the unchanged Rust backend (`../src-tauri/src`), so there is a single source of
truth for both the Tauri app and this build.

## How it fits together

```
win7/
  main.js                 Electron main process: app:// protocol, window, sidecar RPC, plugin:* handlers
  preload.js              exposes window.__TAURI_INTERNALS__ so the existing @tauri-apps/api calls work as-is
  scripts/
    copy-renderer.js      copies ../out (Next export) to renderer/
    build-sidecar.js      builds the Rust sidecar with Rust 1.77.2 and copies it to bin/
    smoke.js              dev smoke test (GYM_SMOKE=1) that drives the IPC bridge from the renderer
  sidecar/
    Cargo.toml            gym-sidecar crate (serde, serde_json, rusqlite, argon2, rand_core)
    src/main.rs           JSON-lines stdio dispatcher for every Tauri command
    tauri-shim/           tiny stand-in for tauri::State + #[tauri::command]
    tauri-shim-macros/    the #[tauri::command] attribute macro (expands to the function as-is)
  build/icon.ico          installer / window icon
```

- **Screens:** `main.js` serves `renderer/` through a custom `app://localhost/` protocol.
- **Bridge:** `preload.js` provides `window.__TAURI_INTERNALS__.invoke`, which is what
  `@tauri-apps/api`'s `invoke()` calls under the hood. App commands are forwarded to the sidecar;
  `plugin:dialog|*`, `plugin:opener|*` and `plugin:window|*` are answered with Electron's own
  dialog / shell / BrowserWindow APIs.
- **Backend:** `sidecar/src/main.rs` compiles the same modules from `../src-tauri/src/*.rs` (via
  `#[path]`) and answers requests such as `{"id": 1, "cmd": "list_members", "args": {"search": ""}}`.
  It is built with **Rust 1.77.2**, the last toolchain whose MSVC standard library still runs on
  Windows 7.
- **Data:** the sidecar uses the same folder as the Tauri app
  (`%APPDATA%\com.mohamad8616.gymmanager`), so an existing club database opens directly.

## Requirements

- Node.js 20+ and pnpm
- Rust via rustup, with the Windows 7 compatible toolchain and (for 32-bit) target:

  ```powershell
  rustup toolchain install 1.77.2 --profile minimal
  rustup target add i686-pc-windows-msvc --toolchain 1.77.2   # only for the 32-bit build
  ```

- Microsoft C++ Build Tools (already required by the Tauri build)
- Network access for `pnpm install` (Electron 22 runtime download)

## Build

```powershell
# 1. build the shared screens (in the project root)
pnpm build

# 2. build the Windows 7 installers (in win7/)
cd win7
pnpm install
pnpm dist          # 64-bit: dist\Gym-Manager-0.1.0-win7-x64-setup.exe
pnpm dist:ia32     # 32-bit: dist\Gym-Manager-0.1.0-win7-ia32-setup.exe
```

`pnpm start` builds the renderer + sidecar and runs the app unpackaged for development.

If the Electron 22 download is slow, set `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`
(and `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`).

## Notes

- Windows 7 needs Service Pack 1 and the usual SHA-2 updates (KB4474419) for modern installers.
- Electron 22 is end-of-life and no longer receives security fixes. This build is meant for old
  offline machines; use the Tauri build on Windows 10/11 wherever possible.
- `GYM_DATA_DIR=<folder>` overrides the data folder (handy for tests);
  `GYM_SMOKE=1` runs the bridge smoke test and exits.
- The sidecar binary is 32/64-bit specific, matching the installer architecture.
