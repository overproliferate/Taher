!macro RestoreTaskbarFallback
  IfFileExists "$LOCALAPPDATA\Taher\TaherRestore.exe" 0 +2
    ExecWait '"$LOCALAPPDATA\Taher\TaherRestore.exe"'
  ; Last resort if the restore tool is missing: show the tray windows directly.
  nsExec::ExecToLog 'powershell.exe -NoProfile -WindowStyle Hidden -Command "Add-Type -Namespace T -Name W -MemberDefinition ''[DllImport(\"user32.dll\")] public static extern IntPtr FindWindow(string c, string n); [DllImport(\"user32.dll\")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string n); [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int c);''; $$h=[T.W]::FindWindow(''Shell_TrayWnd'',$$null); if($$h -ne [IntPtr]::Zero){[void][T.W]::ShowWindow($$h,5)}; $$s=[IntPtr]::Zero; do { $$s=[T.W]::FindWindowEx([IntPtr]::Zero,$$s,''Shell_SecondaryTrayWnd'',$$null); if($$s -ne [IntPtr]::Zero){[void][T.W]::ShowWindow($$s,5)} } while($$s -ne [IntPtr]::Zero)"'
!macroend

!macro customUnInstall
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
