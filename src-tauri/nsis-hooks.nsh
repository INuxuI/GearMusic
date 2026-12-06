; gearmusic:// deep links.
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\gearmusic" "" "URL:GearMusic Protocol"
  WriteRegStr HKCU "Software\Classes\gearmusic" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\gearmusic\DefaultIcon" "" "$INSTDIR\GearMusic.exe,0"
  WriteRegStr HKCU "Software\Classes\gearmusic\shell\open\command" "" '"$INSTDIR\GearMusic.exe" "%1"'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey HKCU "Software\Classes\gearmusic"
!macroend
