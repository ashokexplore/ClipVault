import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
} from 'electron';
import * as path from 'node:path';
import { ClipboardMonitor } from './clipboard-monitor';
import { ClipStore } from './db';

const SHORTCUT = 'CommandOrControl+Shift+V';
/** A hidden window is closed after this long to give its memory back. */
const RELEASE_WINDOW_MS = 3 * 60_000;
const ASSETS = path.join(__dirname, '..', 'assets');
const IS_MAC = process.platform === 'darwin';

let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let store: ClipStore | null = null;
let monitor: ClipboardMonitor | null = null;
let paused = false;
let quitting = false;
let releaseTimer: NodeJS.Timeout | null = null;

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1180,
    height: 720,
    minWidth: 860,
    minHeight: 480,
    show: false,
    title: 'ClipVault',
    icon: path.join(ASSETS, 'icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#f3f3f3',
    // On macOS the window joins whichever Space the user is on when summoned.
    ...(IS_MAC ? { fullscreenable: false } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  if (!IS_MAC) win.removeMenu(); // macOS uses the app menu (see buildAppMenu)

  // The UI is a local file; never navigate away or open remote content in-app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  // Closing the window only hides it; ClipVault keeps running in the tray.
  win.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    hideWindow();
  });
  win.on('closed', () => {
    if (window === win) window = null;
  });

  void win.loadFile(path.join(__dirname, '..', 'dist', 'clipvault', 'browser', 'index.html'));
  return win;
}

/** Shows the main window with the search box focused, creating it if needed. */
function showWindow(): void {
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = null;

  if (!window) {
    const win = (window = createWindow());
    win.once('ready-to-show', () => {
      if (IS_MAC) void app.dock?.show();
      win.show();
      win.focus();
    });
    return; // a new window focuses its search box by itself
  }
  if (window.isMinimized()) window.restore();
  if (IS_MAC) {
    void app.dock?.show();
    app.focus({ steal: true }); // summoned by the shortcut while another app is in front
  }
  window.show();
  window.focus();
  window.webContents.send('ui:focus-search');
}

function hideWindow(): void {
  if (!window) return;
  window.hide();
  // A menu bar app: no Dock icon while the window is away; focus goes back to the previous app.
  if (IS_MAC) {
    app.dock?.hide();
    app.hide();
  }
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    if (window && !window.isVisible()) window.destroy();
  }, RELEASE_WINDOW_MS);
}

function setPaused(value: boolean): void {
  if (paused === value) return;
  paused = value;
  if (paused) monitor?.stop();
  else void monitor?.start();
  refreshTray();
  window?.webContents.send('monitor:paused', paused);
}

function refreshTray(): void {
  if (!tray) return;
  tray.setToolTip(paused ? 'ClipVault (monitoring paused)' : 'ClipVault');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open ClipVault', click: showWindow },
      { label: 'Pause Monitoring', type: 'checkbox', checked: paused, click: () => setPaused(!paused) },
      { type: 'separator' },
      { label: IS_MAC ? 'Quit ClipVault' : 'Exit', click: quit },
    ]),
  );
}

/** macOS needs an application menu for Cmd+C/V/X/A, Cmd+W and Cmd+Q to work. */
function buildAppMenu(): void {
  if (!IS_MAC) return;
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'ClipVault',
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { label: 'Pause Monitoring', accelerator: 'Cmd+Shift+P', click: () => setPaused(!paused) },
          { type: 'separator' },
          { label: 'Hide ClipVault', accelerator: 'Cmd+H', click: hideWindow },
          { type: 'separator' },
          { label: 'Quit ClipVault', accelerator: 'Cmd+Q', click: quit },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'Window',
        submenu: [
          { label: 'Close', accelerator: 'Cmd+W', click: hideWindow },
          { role: 'minimize' },
          { role: 'zoom' },
        ],
      },
    ]),
  );
}

function quit(): void {
  quitting = true;
  app.quit();
}

function notifyChanged(): void {
  window?.webContents.send('clips:changed');
}

function registerIpc(db: ClipStore): void {
  const int = (v: unknown) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);

  ipcMain.handle('clips:query', (_e, filter: unknown, search: unknown, limit: unknown, offset: unknown) =>
    db.query(
      String(filter ?? 'all').slice(0, 32),
      String(search ?? '').slice(0, 500),
      Math.min(Math.max(1, int(limit)), 2000),
      Math.max(0, int(offset)),
    ),
  );
  ipcMain.handle('clips:counts', () => db.counts());
  ipcMain.handle('clips:content', (_e, id: unknown) => db.content(int(id)));
  ipcMain.handle('clips:copy', async (_e, id: unknown) => {
    const text = db.content(int(id));
    if (text === null) return false;
    // The monitor sees this like any other copy, so the item moves to the top.
    await clipboard.writeText(text);
    return true;
  });
  ipcMain.handle('clips:pin', (_e, id: unknown, value: unknown) => {
    db.setPinned(int(id), !!value);
    notifyChanged();
  });
  ipcMain.handle('clips:favorite', (_e, id: unknown, value: unknown) => {
    db.setFavorite(int(id), !!value);
    notifyChanged();
  });
  ipcMain.handle('clips:remove', (_e, id: unknown) => {
    db.remove(int(id));
    notifyChanged();
  });
  ipcMain.handle('clips:clear', async () => {
    const options = {
      type: 'warning' as const,
      title: 'Clear All History',
      message: 'Permanently delete all clipboard history?',
      detail: 'Every stored item is removed, including pinned items and favorites. This cannot be undone.',
      buttons: ['Clear All History', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    };
    const { response } = window
      ? await dialog.showMessageBox(window, options)
      : await dialog.showMessageBox(options);
    if (response !== 0) return false;
    db.clearAll();
    notifyChanged();
    return true;
  });
  ipcMain.handle('monitor:get-paused', () => paused);
  ipcMain.handle('monitor:set-paused', (_e, value: unknown) => {
    setPaused(!!value);
    return paused;
  });
  ipcMain.on('window:hide', hideWindow);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (!IS_MAC) app.setAppUserModelId('com.clipvault.app');
  if (IS_MAC) app.dock?.hide(); // shown again whenever the window is
  app.setAboutPanelOptions({ applicationName: 'ClipVault', copyright: 'Local clipboard history' });
  // A text list needs no GPU; this drops a whole helper process and its memory.
  app.disableHardwareAcceleration();
  app.on('second-instance', showWindow);
  app.on('activate', showWindow); // macOS: Dock icon clicked or app re-opened from Finder

  void app.whenReady().then(() => {
    store = new ClipStore(path.join(app.getPath('userData'), 'clipvault.db'));
    registerIpc(store);

    monitor = new ClipboardMonitor((text) => {
      store!.add(text);
      notifyChanged();
    });
    void monitor.start();

    buildAppMenu();

    if (IS_MAC) {
      // Template images are drawn black/white by macOS to match the menu bar.
      const icon = nativeImage.createFromPath(path.join(ASSETS, 'trayTemplate.png'));
      icon.setTemplateImage(true);
      tray = new Tray(icon);
    } else {
      tray = new Tray(nativeImage.createFromPath(path.join(ASSETS, 'tray.png')));
      tray.on('click', showWindow);
      tray.on('double-click', showWindow);
    }
    refreshTray();

    if (!globalShortcut.register(SHORTCUT, showWindow)) {
      console.warn(`ClipVault: ${SHORTCUT} is in use by another application`);
    }

    // Installed copies start at login, quietly in the tray / menu bar.
    let openedAtLogin = process.argv.includes('--hidden');
    if (app.isPackaged) {
      if (IS_MAC) {
        openedAtLogin ||= app.getLoginItemSettings().wasOpenedAtLogin === true;
        // Only register from /Applications: a copy run from the dmg or Downloads would leave a dangling entry.
        if (app.isInApplicationsFolder()) app.setLoginItemSettings({ openAtLogin: true });
      } else {
        app.setLoginItemSettings({ openAtLogin: true, name: 'ClipVault', args: ['--hidden'] });
      }
    }
    if (!openedAtLogin) showWindow();
  });

  // Keep running in the tray when the window is gone.
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => (quitting = true));
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    monitor?.stop();
    store?.close();
  });
}
