# ClipVault

Local, private clipboard history for **macOS** and **Windows**.

ClipVault quietly remembers the text you copy, so you can search it and copy it again later. Everything is stored in a single SQLite file on your own computer. Nothing is ever sent anywhere.

## Features

- Automatic history of everything you copy as text
- Instant search (substring search over your whole history)
- Automatic categories: Text, URL, Email, SQL, JSON, XML, Code, Command Line
- Pin and favorite items so they never expire
- Duplicate copies are merged (with a copy counter)
- Pause monitoring before copying something sensitive
- Lives in the menu bar (macOS) or tray (Windows); opens with a global shortcut
- Starts at login, hidden

## Download

Get the latest version from the [Releases page](https://github.com/ashokexplore/ClipVault/releases).

| Platform | File |
| --- | --- |
| macOS, Apple Silicon (M1/M2/M3/M4) | `ClipVault-<version>-mac-arm64.dmg` |
| macOS, Intel | `ClipVault-<version>-mac-x64.dmg` |
| Windows 10/11 (64-bit) | `ClipVault-Setup-<version>.exe` |

### Install on macOS

1. Open the `.dmg` and drag **ClipVault** into **Applications**.
2. The app is not notarized by Apple, so the first launch is blocked. Either:
   - open **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to ClipVault, or
   - run this once in Terminal:

     ```bash
     xattr -dr com.apple.quarantine /Applications/ClipVault.app
     ```

3. Open ClipVault. A clipboard icon appears in the menu bar.

Requires macOS 12 Monterey or later.

### Install on Windows

Run `ClipVault-Setup-<version>.exe`. The app is not code-signed, so SmartScreen may warn you: click **More info → Run anyway**.

## Usage

| Action | macOS | Windows |
| --- | --- | --- |
| Open ClipVault, search focused | `⌘ ⇧ V` | `Ctrl+Shift+V` |
| Hide the window | `Esc` or `⌘ W` | `Esc` |
| Pause / resume monitoring | menu bar icon, or `⌘ ⇧ P` in the window | tray icon |
| Quit | `⌘ Q` or menu bar icon → Quit | tray icon → Exit |

Closing the window only hides it; ClipVault keeps running in the menu bar / tray.

> Note: while ClipVault runs, it owns this shortcut, so other apps that use `⌘ ⇧ V` / `Ctrl+Shift+V` (often "paste as plain text") no longer receive it.

## Privacy

All history is stored locally:

- macOS: `~/Library/Application Support/ClipVault/clipvault.db`
- Windows: `%APPDATA%\ClipVault\clipvault.db`

ClipVault stores everything you copy as text, **including passwords**. Use *Pause Monitoring* before copying something sensitive, delete single items from the details pane, or use *Clear All History*. History holds up to 20,000 items; older unpinned, unstarred items are removed automatically.

## Build from source

Requirements: Node.js 22+ and npm.

```bash
npm install
```

```bash
npm start
```

Build installers:

```bash
npm run dist:mac
```

```bash
npm run dist:win
```

Output goes to `release/`. macOS builds produce `.dmg` and `.zip` files for both Apple Silicon and Intel; they are ad-hoc signed (not notarized). Windows builds produce an NSIS installer.

Regenerate the icons (no dependencies) with `npm run icons`.

### Project layout

- `electron/` – main process: clipboard monitor, SQLite store (`node:sqlite`), tray/menu bar, global shortcut
- `src/` – Angular UI
- `scripts/` – icon generator and build helpers
- `installer/` – optional script-based Windows installer

## License

[MIT](LICENSE)
