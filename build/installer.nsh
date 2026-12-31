; Only computers on the same local network may reach Neda.
!macro customInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Neda"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Neda" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" remoteip=localsubnet profile=any enable=yes'
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    nsExec::Exec 'netsh advfirewall firewall delete rule name="Neda"'
  ${endIf}
!macroend
