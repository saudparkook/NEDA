; Only computers on the same local network may reach Neda.
!macro customInstall
  ; Keep this installer so the hub can hand it to the other computers.
  ${if} $EXEPATH != "$INSTDIR\update\Neda-Setup.exe"
    CreateDirectory "$INSTDIR\update"
    CopyFiles /SILENT "$EXEPATH" "$INSTDIR\update\Neda-Setup.exe"
  ${endIf}
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Neda"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Neda" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" remoteip=localsubnet profile=any enable=yes'
!macroend

!macro customUnInstall
  RMDir /r "$INSTDIR\update"
  ${ifNot} ${isUpdated}
    nsExec::Exec 'netsh advfirewall firewall delete rule name="Neda"'
  ${endIf}
!macroend
