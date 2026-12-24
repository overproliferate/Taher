!macro customUnInstall
  ; Always put the Windows taskbar back if Taher is removed.
  IfFileExists "$INSTDIR\resources\helper\TaherRestore.exe" 0 +2
    ExecWait '"$INSTDIR\resources\helper\TaherRestore.exe"'
!macroend

!macro customInstall
  ; Nothing to install on the machine beyond the app files.
!macroend
