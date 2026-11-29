<<<<<<< HEAD
# Gym Manager (stage 1: setup and login)

## Requirements (Windows)
- Node.js 20+
- Rust (https://rustup.rs)
- Microsoft C++ Build Tools (Visual Studio installer, "Desktop development with C++")
- WebView2 (already installed on Windows 10/11)

## Run in development
    npm install
    npm run tauri dev

## Build the Windows installer
    npm run tauri build
Output: src-tauri/target/release/bundle/

## Before the first build
Generate app icons from any square PNG (1024x1024 recommended):
    npm run tauri icon path/to/logo.png
Change "identifier" in src-tauri/tauri.conf.json to your own reverse-domain id.

## Where data is stored
gym.db lives in the app data folder (on Windows: %APPDATA%\com.yourname.gymmanager\).
=======
# sport-clubs
>>>>>>> 618b989f987ddde9e44365d9b56a04c38b54cf0f
