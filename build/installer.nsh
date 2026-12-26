; Per-user only. Skip the install-mode page so setup cannot become a machine-wide install.
; Taher is an add-on for the signed-in user. It does not replace the Windows shell,
; change Winlogon, write HKLM, or modify Windows system files.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customInstall
  ; Register the normal per-user Run entry so the next sign-in starts Taher
  ; for this user. HKCU only. Setup does not install for every user.
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Taher" '"$INSTDIR\Taher.exe" --opened-at-login'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Taher"
  ; Per-user sparse identity package so the unpackaged helper can read notifications.
  ; Current user only. Does not replace the shell, change Winlogon, or write system files.
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Import-Certificate -FilePath ''$INSTDIR\resources\identity\taher-identity.cer'' -CertStoreLocation Cert:\CurrentUser\TrustedPeople | Out-Null; Get-AppxPackage -Name Taher.Identity | Remove-AppxPackage; Add-AppxPackage -Path ''$INSTDIR\resources\identity\Taher.Identity.msix'' -ExternalLocation ''$INSTDIR''"'
!macroend

!macro RestoreTaskbarFallback
  IfFileExists "$LOCALAPPDATA\Taher\TaherRestore.exe" 0 +2
    ExecWait '"$LOCALAPPDATA\Taher\TaherRestore.exe"'
  ; Last resort if the restore tool is missing: show the tray windows directly.
  nsExec::ExecToLog 'powershell.exe -NoProfile -WindowStyle Hidden -Command "Add-Type -Namespace T -Name W -MemberDefinition ''[DllImport(\"user32.dll\")] public static extern IntPtr FindWindow(string c, string n); [DllImport(\"user32.dll\")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string n); [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int c);''; $$h=[T.W]::FindWindow(''Shell_TrayWnd'',$$null); if($$h -ne [IntPtr]::Zero){[void][T.W]::ShowWindow($$h,5)}; $$s=[IntPtr]::Zero; do { $$s=[T.W]::FindWindowEx([IntPtr]::Zero,$$s,''Shell_SecondaryTrayWnd'',$$null); if($$s -ne [IntPtr]::Zero){[void][T.W]::ShowWindow($$s,5)} } while($$s -ne [IntPtr]::Zero)"'
!macroend

!macro customUnInstall
  ; Remove the per-user sign-in entry. This does not touch the Windows shell or Winlogon.
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Taher"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "taher"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Taher"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "taher"
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Get-AppxPackage -Name Taher.Identity | Remove-AppxPackage; Get-ChildItem Cert:\CurrentUser\TrustedPeople | Where-Object { $$_.Subject -eq ''CN=Taher'' } | Remove-Item"'
  ; Stop Taher first so it cannot hide the taskbar again after restore.
  nsExec::ExecToLog 'taskkill /IM Taher.exe /F'
  nsExec::ExecToLog 'taskkill /IM TaherHelper.exe /F'
  IfFileExists "$INSTDIR\resources\helper\TaherRestore.exe" restore_installed
  IfFileExists "$LOCALAPPDATA\Taher\TaherRestore.exe" restore_spare
  Goto restore_fallback
  restore_installed:
    ExecWait '"$INSTDIR\resources\helper\TaherRestore.exe"'
    Goto restore_done
  restore_spare:
    ExecWait '"$LOCALAPPDATA\Taher\TaherRestore.exe"'
    Goto restore_done
  restore_fallback:
    !insertmacro RestoreTaskbarFallback
  restore_done:
!macroend

!macro customUnInstallSection
  ; Run restore again after files are removed, in case the app restarted during uninstall.
  !insertmacro RestoreTaskbarFallback
!macroend
