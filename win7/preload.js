// Preload script for the Windows 7 (Electron 22) build.
//
// The screens are the unchanged Tauri frontend: they call invoke() from @tauri-apps/api, which
// forwards everything to window.__TAURI_INTERNALS__.invoke(cmd, args). Here that object is
// provided and the call is handed to the main process, which answers app commands from the Rust
// sidecar and the few plugin:* commands (dialogs, opener, window) with Electron's own APIs.

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("__TAURI_INTERNALS__", {
  // Results come back wrapped as { ok: true, value } / { ok: false, error } so that backend
  // error keys (e.g. "err_not_logged_in") reach the screens unchanged, exactly like in Tauri.
  invoke: async (cmd, args) => {
    const reply = await ipcRenderer.invoke("tauri:invoke", cmd, args || {});
    if (reply && reply.ok) return reply.value;
    throw reply && reply.error !== undefined ? reply.error : "err_generic";
  },
  transformCallback: () => 0,
  unregisterCallback: () => {},
  convertFileSrc: (filePath) => filePath,
  metadata: {
    currentWindow: { label: "main" },
    currentWebview: { label: "main" },
  },
});
