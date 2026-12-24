"use strict";

// Electron 22 main process for the Windows 7 build of Gym Manager.
//
//  * serves the unchanged Next.js static export (renderer/) through the app:// protocol
//  * starts the Rust backend as a sidecar (bin/gym-sidecar.exe, packaged under resources/sidecar)
//  * answers the Tauri commands the screens send through window.__TAURI_INTERNALS__:
//      - app commands            -> sidecar (JSON lines over stdin/stdout)
//      - plugin:dialog|*         -> Electron dialog
//      - plugin:opener|*         -> Electron shell
//      - plugin:window|*         -> Electron BrowserWindow

const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, shell } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const APP_ID = "com.mohamad8616.gymmanager";
const APP_TITLE = "Gym Manager";
const RENDERER_DIR = path.join(__dirname, "renderer");

// Same data folder as the Tauri app: %APPDATA%\com.mohamad8616.gymmanager (Roaming on Windows).
const DATA_DIR = process.env.GYM_DATA_DIR || path.join(app.getPath("appData"), APP_ID);

let mainWindow = null;
let quitting = false;

// ---------------------------------------------------------------------------------------------
// Sidecar (Rust backend)
// ---------------------------------------------------------------------------------------------

function sidecarExe() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "sidecar", "gym-sidecar.exe");
  }
  return path.join(__dirname, "bin", "gym-sidecar.exe");
}

let child = null;
let nextId = 1;
const pending = new Map();
let stderrBuf = "";
let started = null;

function startSidecar() {
  if (started) return started;
  started = new Promise((resolve, reject) => {
    const exe = sidecarExe();
    if (!fs.existsSync(exe)) {
      reject(new Error("Backend not found at " + exe + "\nRun \"npm run build:sidecar\" first."));
      return;
    }

    child = spawn(exe, [], {
      env: Object.assign({}, process.env, { GYM_DATA_DIR: DATA_DIR }),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    let buf = "";
    let ready = false;

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch (e) {
          continue;
        }
        if (msg.ready) {
          if (!ready) {
            ready = true;
            resolve();
          }
          continue;
        }
        const waiter = pending.get(msg.id);
        if (!waiter) continue;
        pending.delete(msg.id);
        if (msg.ok) waiter.resolve(msg.data);
        else waiter.reject(msg.error);
      }
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d) => {
      stderrBuf += d;
      console.error("[sidecar] " + String(d).trim());
    });

    child.on("error", (err) => {
      if (!ready) reject(err);
    });

    child.on("exit", (code) => {
      const detail = stderrBuf.trim();
      const err = new Error("The backend stopped (exit code " + code + ")" + (detail ? ":\n" + detail : ""));
      if (!ready) {
        reject(err);
        return;
      }
      for (const waiter of pending.values()) waiter.reject("err_generic");
      pending.clear();
      if (!quitting) {
        dialog.showErrorBox(APP_TITLE, "The backend stopped unexpectedly.\n\n" + err.message);
        app.quit();
      }
    });
  });
  return started;
}

function callSidecar(cmd, args) {
  return new Promise((resolve, reject) => {
    if (!child || !child.stdin.writable) {
      reject("err_generic");
      return;
    }
    const id = nextId++;
    pending.set(id, { resolve, reject });
    child.stdin.write(JSON.stringify({ id: id, cmd: cmd, args: args || {} }) + "\n");
  });
}

// ---------------------------------------------------------------------------------------------
// Tauri plugin:* commands implemented with Electron APIs
// ---------------------------------------------------------------------------------------------

function toElectronFilters(filters) {
  if (!Array.isArray(filters)) return undefined;
  return filters.map((f) => ({
    name: (f && f.name) || "Files",
    extensions: Array.isArray(f && f.extensions) ? f.extensions : [],
  }));
}

// Tauri dialog button enum -> labels shown by Electron (the clicked label is sent back, which is
// what plugin-dialog's ask()/message() compare against).
function dialogButtons(buttons) {
  if (buttons === undefined || buttons === null || buttons === "Ok") {
    return { labels: ["OK"], cancelIndex: 0 };
  }
  if (buttons === "OkCancel") return { labels: ["Ok", "Cancel"], cancelIndex: 1 };
  if (buttons === "YesNo") return { labels: ["Yes", "No"], cancelIndex: 1 };
  if (buttons === "YesNoCancel") return { labels: ["Yes", "No", "Cancel"], cancelIndex: 2 };
  if (buttons.OkCustom !== undefined) return { labels: [String(buttons.OkCustom)], cancelIndex: 0 };
  if (buttons.OkCancelCustom !== undefined) {
    return { labels: buttons.OkCancelCustom.map(String), cancelIndex: 1 };
  }
  if (buttons.YesNoCancelCustom !== undefined) {
    return { labels: buttons.YesNoCancelCustom.map(String), cancelIndex: 2 };
  }
  return { labels: ["OK"], cancelIndex: 0 };
}

async function handleDialog(cmd, args) {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;

  if (cmd === "plugin:dialog|open") {
    const o = args.options || {};
    const properties = [];
    properties.push(o.directory ? "openDirectory" : "openFile");
    if (o.multiple) properties.push("multiSelections");
    const res = await dialog.showOpenDialog(win, {
      title: o.title || undefined,
      defaultPath: o.defaultPath || undefined,
      filters: toElectronFilters(o.filters),
      properties: properties,
    });
    if (res.canceled || !res.filePaths || res.filePaths.length === 0) return null;
    return o.multiple ? res.filePaths : res.filePaths[0];
  }

  if (cmd === "plugin:dialog|save") {
    const o = args.options || {};
    const res = await dialog.showSaveDialog(win, {
      title: o.title || undefined,
      defaultPath: o.defaultPath || undefined,
      filters: toElectronFilters(o.filters),
    });
    return res.canceled || !res.filePath ? null : res.filePath;
  }

  if (cmd === "plugin:dialog|message") {
    const buttons = dialogButtons(args.buttons);
    const type = args.kind === "error" ? "error" : args.kind === "warning" ? "warning" : "info";
    const res = await dialog.showMessageBox(win, {
      type: type,
      title: args.title || APP_TITLE,
      message: String(args.message || ""),
      buttons: buttons.labels,
      defaultId: 0,
      cancelId: buttons.cancelIndex,
      noLink: true,
    });
    return buttons.labels[res.response] !== undefined ? buttons.labels[res.response] : buttons.labels[0];
  }

  throw "err_generic";
}

async function handleOpener(cmd, args) {
  if (cmd === "plugin:opener|open_url") {
    await shell.openExternal(String(args.url || ""));
    return null;
  }
  if (cmd === "plugin:opener|open_path") {
    const err = await shell.openPath(String(args.path || ""));
    if (err) throw err;
    return null;
  }
  if (cmd === "plugin:opener|reveal_item_in_dir") {
    const first = Array.isArray(args.paths) ? args.paths[0] : null;
    if (first) shell.showItemInFolder(String(first));
    return null;
  }
  throw "err_generic";
}

function handleWindow(cmd, args) {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) throw "err_generic";

  switch (cmd) {
    case "plugin:window|is_fullscreen":
      return win.isFullScreen();
    case "plugin:window|set_fullscreen":
      win.setFullScreen(Boolean(args.value));
      return null;
    case "plugin:window|set_size": {
      // plugin-window wraps the size as Size { size: LogicalSize { type, width, height } }.
      const value = args.value || {};
      const size = value.size || value;
      const width = Math.round(Number(size.width));
      const height = Math.round(Number(size.height));
      if (!(width > 0 && height > 0)) throw "err_generic";
      if (size.type === "Physical") win.setSize(width, height);
      else win.setContentSize(width, height);
      return null;
    }
    case "plugin:window|center":
      win.center();
      return null;
    case "plugin:window|is_maximized":
      return win.isMaximized();
    case "plugin:window|is_minimized":
      return win.isMinimized();
    case "plugin:window|set_title":
      win.setTitle(String(args.value || APP_TITLE));
      return null;
    default:
      throw "err_generic";
  }
}

ipcMain.handle("tauri:invoke", async (_event, cmd, args) => {
  try {
    if (typeof cmd !== "string") throw "err_generic";
    const a = args && typeof args === "object" ? args : {};
    let value;
    if (cmd.indexOf("plugin:dialog|") === 0) value = await handleDialog(cmd, a);
    else if (cmd.indexOf("plugin:opener|") === 0) value = await handleOpener(cmd, a);
    else if (cmd.indexOf("plugin:window|") === 0) value = handleWindow(cmd, a);
    else value = await callSidecar(cmd, a);
    return { ok: true, value: value === undefined ? null : value };
  } catch (e) {
    return { ok: false, error: typeof e === "string" ? e : (e && e.message) || "err_generic" };
  }
});

// ---------------------------------------------------------------------------------------------
// app:// protocol serving the Next.js static export
// ---------------------------------------------------------------------------------------------

protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

function registerAppProtocol() {
  protocol.registerFileProtocol("app", (request, callback) => {
    try {
      const url = new URL(request.url);
      let rel = decodeURIComponent(url.pathname);
      if (!rel || rel === "/") rel = "/index.html";

      const target = path.normalize(path.join(RENDERER_DIR, rel));
      const inside = target === RENDERER_DIR || target.indexOf(RENDERER_DIR + path.sep) === 0;
      if (!inside) {
        callback({ error: -10 });
        return;
      }

      if (fs.existsSync(target) && fs.statSync(target).isFile()) {
        callback({ path: target });
        return;
      }

      // Missing asset (has an extension) is a real 404; extension-less paths fall back to the
      // single page so in-app navigation keeps working.
      if (path.extname(rel)) callback({ error: -6 });
      else callback({ path: path.join(RENDERER_DIR, "index.html") });
    } catch (e) {
      callback({ error: -2 });
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Window and lifecycle
// ---------------------------------------------------------------------------------------------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: APP_TITLE,
    fullscreen: true,
    show: false,
    backgroundColor: "#111111",
    icon: path.join(__dirname, "build", "icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  // Keep the configured title; the page's <title> must not replace it.
  mainWindow.on("page-title-updated", (e) => e.preventDefault());
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.loadURL("app://localhost/index.html");

  // Development smoke test (GYM_SMOKE=1): drives the IPC bridge from the renderer and quits.
  if (process.env.GYM_SMOKE) {
    mainWindow.webContents.once("did-finish-load", () => {
      require("./scripts/smoke")(mainWindow, app);
    });
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    registerAppProtocol();

    try {
      await startSidecar();
    } catch (e) {
      dialog.showErrorBox(APP_TITLE, "Could not start the backend.\n\n" + ((e && e.message) || String(e)));
      app.quit();
      return;
    }

    createWindow();
  });

  app.on("before-quit", () => {
    quitting = true;
  });

  app.on("will-quit", () => {
    if (child) {
      try {
        child.stdin.end();
        child.kill();
      } catch (e) {
        /* already gone */
      }
    }
  });

  app.on("window-all-closed", () => app.quit());
}
