# Gym Manager

An offline desktop program for gym and martial arts clubs. It runs on Windows and Linux and keeps all data on the computer.

- **Dashboard home:** active/total member counts, today's check-ins, today's net income (managers), and an "Expiring soon" follow-up list (7/14/30 days).
- **Members:** registration with an automatic member-since date, optional phone number (Persian digits normalized automatically; shown in Details only), name/phone search that understands Persian/Arabic letter variants, sort by name / member-since date / payment status / debt, filters by payment status, membership, debt and class (martial arts clubs) with active-filter chips, guests, details, activate/deactivate, subscription history, debts shown on the member profile, and Excel-ready CSV export of the filtered list.
- **Subscriptions and receipts:** monthly plans with prices set by the manager. Every sale has a payment date chosen on a Jalali calendar (defaults to today; can be backdated when a payment is entered later) — the subscription starts on that date and the income is counted there. Duration defaults to 1 month (1–24 months) and can also end on a manually chosen date: the end date picker always shows the resulting end date, and the price follows the number of months the period covers (a started month counts as one). Renewals start when the current subscription ends. A subscription can be recorded as paid or as an unpaid debt. Payment colours show who is paid, who is ending soon, and who is not subscribed. Every sale opens a printable payment receipt, and past payments can be reprinted from subscription history.
- **Debts:** unpaid amounts (for example months of classes without payment) are saved on the member's profile and listed in Accounting. Each debt can be paid in parts; every received payment keeps its own payment date, counts as income on that date, and reduces the remaining debt. Open debts, debtors and the month's debt collections are shown in Accounting.
- **Check-in:** once per member per day. Press Enter to check in the first match immediately and keep the cursor in the search box.
- **Classes (martial arts clubs):** several days per class, any start and end time, a "Current class" page that shows who is in the class now.
- **Other income:** private classes, tips and other services, with prices set by the manager.
- **Product sales & inventory:** sell drinks, sportswear, sports equipment and other goods at the counter. Managers keep the product catalogue (category, unit, sale price, barcode, low-stock alert) and record wholesale purchases with freight/other purchase costs. Stock is tracked with a perpetual inventory ledger using the moving weighted average cost method: purchases capitalise into inventory (an asset), sales recognise revenue net of discount and cost of goods sold, and each sale prints a receipt. Includes voiding with stock reversal, a per-product stock card, low-stock alerts and an inventory / gross-profit report with CSV export. Receptionists can sell products but do not see cost or profit figures.
- **Accounting (managers):** monthly report in the Jalali calendar: subscription and other income, debt collections, product sales revenue and cost of goods sold (gross profit), expenses by category, net profit, outstanding debts, plus CSV report export.
- **Staff accounts and passwords:** receptionists can register members and check in, but cannot see accounting. Everyone can change their own password in Settings; managers can reset receptionist passwords in Staff.
- **Backup & restore section:** a dedicated sidebar page (managers only) with separate **Get a backup of data** and **Restore from a backup file** cards. One `.db` file holds all the data of a club.
- **Several clubs:** each club has its own database, so creating a new club never changes another.
- **English, Persian and Kurdish (Sorani)**, with right-to-left layout for Persian and Kurdish, and six colour themes.
- **Help tab** with instructions for every part of the program.

Technology: [Tauri 2](https://tauri.app) (desktop shell), Rust (backend and database access), SQLite (data), Next.js and React (screens).

---

## Requirements

**All systems:** Node.js 20 or newer, pnpm (`npm install -g pnpm`), and Rust (install from https://rustup.rs).

**Windows 10 and 11:**
- Microsoft C++ Build Tools with the "Desktop development with C++" workload.
- Microsoft Edge WebView2 Runtime. It is already installed on Windows 10 and 11.

**Linux (Ubuntu, Debian, Kubuntu and similar):**

```bash
sudo apt install -y build-essential curl wget file libssl-dev libgtk-3-dev \
  libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev
```

## Run it while developing

```bash
pnpm install
pnpm tauri dev
```

The first start takes several minutes while Rust compiles the program.

## Run the tests

```bash
cd src-tauri
cargo test
```

The tests cover the Jalali calendar, subscription dates, payment status, the login limit, backup and restore, class times, income and the monthly report.

---

## Build the program for Windows (.exe / .msi)

Build on Windows for a Windows installer. Build on Linux for a Linux package.

1. **Add the app icon.** Prepare a square PNG of at least 1024×1024 pixels, then run:

   ```bash
   pnpm tauri icon path/to/logo.png
   ```

   This creates the icon files in `src-tauri/icons`.

2. **Build:**

   ```bash
   pnpm tauri build
   ```

3. **Find the installer** in `src-tauri\target\release\bundle\`:
   - `nsis\Gym Manager_1.0.0_x64-setup.exe`: the installer for users (recommended).
   - `msi\Gym Manager_1.0.0_x64_en-US.msi`: an alternative installer for IT departments.

   Users run the setup file and get a Start-menu entry and an uninstaller.

## Build the program for Linux (.deb / .rpm / .AppImage)

On Linux (for example Kubuntu), after the requirements above and the icon step:

```bash
pnpm tauri build
```

The packages are in `src-tauri/target/release/bundle/`:
- `deb/*.deb`: install with `sudo apt install ./Gym*.deb` (Ubuntu, Kubuntu, Debian).
- `rpm/*.rpm`: for Fedora, openSUSE and similar.
- `appimage/*.AppImage`: runs on most Linux systems without installing. Make it executable with `chmod +x` and start it.

## Build both automatically on GitHub

The file `.github/workflows/build.yml` builds the Windows and Linux packages on GitHub's servers. Push the project to GitHub, open the **Actions** tab, select the latest run, and download the artifacts `gym-manager-Windows` and `gym-manager-Linux` from the bottom of the page. This is the easiest way to get both versions without installing the build tools on each machine. Keep the icon files in the repository, because the build needs them.

## Windows 7

The main version uses Tauri 2, which requires **Windows 10 or 11**. For Windows 7 (and 8 / 8.1) there is a separate build in the [`win7/`](win7/README.md) folder: an Electron 22 shell that loads the same screens and runs the same Rust backend as a sidecar process.

Run it in development with hot reload (equivalent to `pnpm tauri dev`):

```powershell
pnpm dev:win7          # from the project root; or `cd win7; pnpm dev`
```

Build its installers:

```powershell
pnpm build
cd win7
pnpm install
pnpm dist          # dist\Gym-Manager-1.0.0-win7-x64-setup.exe
pnpm dist:ia32     # dist\Gym-Manager-1.0.0-win7-ia32-setup.exe (32-bit Windows 7)
```

See [`win7/README.md`](win7/README.md) for details.

---

## Where the data is

Each club is one SQLite database file in the app data folder:

- **Windows:** `%APPDATA%\com.mohamad8616.gymmanager\`
- **Linux:** `~/.local/share/com.mohamad8616.gymmanager/`

The first club is `gym.db`. Further clubs are in the `accounts` folder, and `accounts.json` remembers the list and the last club used. Do not edit these files by hand.

## Backup and restore

In the sidebar's dedicated **Backup & restore** page (managers only):

- **Get a backup of data → Create backup** saves all the data of the open club into one `.db` file at the location you pick, then shows the saved path.
- **Restore from a backup file → Restore from backup** replaces the open club's data with the chosen `.db` backup. Before it does, the current data is copied to `gym-before-restore-<time>.db` in the app folder. After a restore, sign in again.

Keep backups on a USB drive or another disk, not only on the computer that runs the program.

## Several clubs

On the login screen, the **Club** list chooses which club to open. **Create new account** starts a new, empty club with its own data. Existing clubs are not changed.

## Colour themes

Settings → Theme offers six themes: black and yellow, white and orange, ocean, forest, rose and sand.

## Changing the developer page

The **About the developer** page reads its details from `lib/developer.ts`. Edit the name, phone, e-mail, website, GitHub address or the introduction there, then build again.

## Changing the Help tab

The text of the Help tab is in `lib/help.ts`, in Persian and English.

## Project layout

```
app/                   pages and global styles
components/            screens (members, classes, accounting, settings, help, login ...)
lib/                   calendar, money, dates, translations helpers, developer details, help text
locales/               translations (en.json, fa.json, ku.json — same keys in all)
src-tauri/src/         Rust backend: database, login, subscriptions, classes, income, backup, accounts
src-tauri/tauri.conf.json   app name, window and bundle settings
.github/workflows/     automatic Windows and Linux builds
```

## Security notes

- Passwords are stored as Argon2 hashes, never as plain text.
- After 5 wrong passwords an account is locked for 1 minute, and each further mistake doubles the wait (up to 15 minutes). The counter survives restarts.
- Only managers can change prices, void subscriptions, manage staff, see accounting or product costs/profits, manage the product catalogue and wholesale purchases, or create backups. Receptionists can sell products and subscriptions. The checks are made in the Rust backend, not only on the screens.
- Users can change their own password in Settings with their current password. Managers can reset receptionist passwords in Staff. There is no automatic reset for a forgotten owner password: keep a backup, and keep the owner's password safe.

## Licence

Choose a licence before publishing the repository. Without one, the code is "all rights reserved".
