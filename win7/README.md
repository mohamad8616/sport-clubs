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
    dev.js                dev launcher (`pnpm dev`): Next dev server + Rust sidecar + Electron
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
pnpm dist          # 64-bit: dist\Gym-Manager-1.0.0-win7-x64-setup.exe
pnpm dist:ia32     # 32-bit: dist\Gym-Manager-1.0.0-win7-ia32-setup.exe
```

## Development (hot reload, like `pnpm tauri dev`)

```powershell
# From the project root:
pnpm dev:win7

# Or from win7/:
pnpm install   # first time only
pnpm dev
```

`pnpm dev` starts the Next.js dev server on `http://localhost:3000` (or reuses one already running),
builds the Rust sidecar with Rust `1.77.2` (incremental, so repeat launches are fast), and opens the
Electron 22 window pointed at that dev server. Frontend edits hot-reload in the window. Closing the
Electron window also stops the Next.js dev server started by the script.

- If you edit **Rust** code (`src-tauri/src/*.rs` or `win7/sidecar/`), stop and re-run `pnpm dev` to
  rebuild and restart the sidecar (same as restarting `pnpm tauri dev` after Rust changes).
- Do **not** run root `pnpm dev` on its own expecting a window: root `pnpm dev` only runs the Next.js
  web server. Use `pnpm dev:win7` (or `win7/` `pnpm dev`) to get the desktop window.
- `pnpm start` in `win7/` is the static-export alternative: it requires `pnpm build` in the root first
  and serves `../out` via `app://localhost/` (no hot reload).
- `GYM_NO_SANDBOX=1` passes `--no-sandbox` to Electron (only needed inside certain sandboxed shells).

## Production-style local run (no hot reload)

`pnpm start` (after `pnpm build` in the root) copies `../out` into `win7/renderer/` and serves it via
`app://` from the Electron binary without installing anything.

## Window behavior

- Opens in a **normal framed window** with the native Windows title bar (minimize, maximize/restore,
  close) always visible, centered on the primary monitor.
- The initial size is `1200x800` (or smaller if the monitor's work area is smaller), so the caption
  buttons never fall off-screen on high-DPI / scaled displays.
- The in-app fullscreen button (and `F11` once inside the main app shell) switches between full
  screen and the normal window. Exiting full screen restores the window size and centers it.
- Set `GYM_FULLSCREEN=1` when launching to start in full screen instead (for kiosk-style use).

If the Electron 22 download is slow, set `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`
(and `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`).

## Notes

- Windows 7 needs Service Pack 1 and the usual SHA-2 updates (KB4474419) for modern installers.
- Electron 22 is end-of-life and no longer receives security fixes. This build is meant for old
  offline machines; use the Tauri build on Windows 10/11 wherever possible.
- `GYM_DATA_DIR=<folder>` overrides the data folder (handy for tests);
  `GYM_SMOKE=1` runs the bridge smoke test (window controls, phone numbers, dashboard summary,
  password change, CSV export, backup/restore round-trip) and exits;
  `GYM_FULLSCREEN=1` starts in full screen.
- The sidecar binary is 32/64-bit specific, matching the installer architecture.

## Tests

- `python scripts/e2e-sidecar.py [path-to-sidecar.exe]` exercises all 72 backend commands directly
  over the JSON-lines sidecar protocol against a temporary `GYM_DATA_DIR` (including Persian-digit
  phones, search normalization, expiring-dashboard window boundaries, password change/reset,
  receptionist permission boundaries, product purchases/sales with freight allocation, moving
  average COGS, stock cards, voids, CSV BOM export, and backup/restore), then checks a clean exit.
- `GYM_SMOKE=1 GYM_DATA_DIR=<empty-folder> ./node_modules/.bin/electron .` runs the Electron
  IPC bridge smoke test.

## Shared features

The renderer is the exact Next.js export from the root project, so it includes the Dashboard home
view, member phone numbers and CSV export, printable payment receipts, member debts (recorded on
the member profile and in Accounting, paid in parts with their own payment dates), backdatable
Jalali payment dates chosen on a calendar, Enter-to-check-in, the
dedicated **Backup & restore** sidebar page, Profile page, password change/reset, Persian-digit
money inputs, Ctrl+S shortcuts and the **Product sales & inventory** section (product catalogue,
wholesale purchases with capitalised freight, point-of-sale with discounts and receipts, moving
weighted average COGS, stock cards, low-stock alerts and the inventory / gross-profit report),
in English, Persian and Kurdish (Sorani).
