; liner:// deep links (share links bounce here from link.tryliner.fun)
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\liner" "" "URL:Liner Protocol"
  WriteRegStr HKCU "Software\Classes\liner" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\liner\DefaultIcon" "" "$INSTDIR\liner.exe,0"
  WriteRegStr HKCU "Software\Classes\liner\shell\open\command" "" '"$INSTDIR\liner.exe" "%1"'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey HKCU "Software\Classes\liner"
!macroend
