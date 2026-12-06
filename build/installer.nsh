; Remove the "start with Windows" entry ClipVault registers for itself.
!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "ClipVault"
!macroend
