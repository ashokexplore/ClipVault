ClipVault 1.0.0 - local clipboard history for Windows 10/11 (64-bit)
======================================================================

INSTALL
  1. If you downloaded this zip (browser, email, chat): right-click the
     zip, choose Properties, tick "Unblock", click OK. Skip this if there
     is no Unblock box.
  2. Extract the whole zip to any folder.
  3. Double-click Install.cmd.

  ClipVault is installed for your user only, under
  %LOCALAPPDATA%\Programs\ClipVault, and starts right away. It adds a
  Start Menu shortcut and starts with Windows, hidden in the tray.
  After installing you can delete the extracted folder.

  The app is not code-signed, so Windows SmartScreen or your company's
  security software may warn about it or ask for approval.

USE
  Ctrl+Shift+V     open ClipVault with the search box focused
  Tray icon        click to open; right-click for Open ClipVault,
                   Pause Monitoring, Exit
  Esc              hide the window (ClipVault keeps running in the tray)

  Note: while ClipVault runs, Ctrl+Shift+V no longer does "paste as plain
  text" in other apps.

PRIVACY
  Everything you copy as text is stored on this PC only, in
  %APPDATA%\ClipVault. Nothing is sent anywhere. That includes passwords
  you copy: use Pause Monitoring before copying anything sensitive, delete
  single items from the details pane, or use Clear All History.

UPGRADE
  Run Install.cmd from the newer zip. Your history is kept.

UNINSTALL
  Settings > Apps > Installed apps > ClipVault > Uninstall, or run
    powershell -NoProfile -File "%LOCALAPPDATA%\Programs\ClipVault\Uninstall-ClipVault.ps1"
  You are asked whether to delete your clipboard history as well.
