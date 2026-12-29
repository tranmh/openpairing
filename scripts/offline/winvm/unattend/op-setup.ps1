# First-logon setup of the openpairing Windows test VM (runs elevated, from autounattend.xml).
# Copied to C:\op-setup\ together with authorized_key.pub, credentials.txt and the fallback MSI.
$ErrorActionPreference = 'Continue'
$here = 'C:\op-setup'
function Log($m) { Write-Output ("[{0}] {1}" -f (Get-Date -Format s), $m) }

Log 'start'
$cred = @{}
Get-Content "$here\credentials.txt" | ForEach-Object { $k, $v = $_ -split '=', 2; $cred[$k] = $v }

# --- Permanent auto-logon (the unattend AutoLogon has a LogonCount) -----------------------
$wl = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
Set-ItemProperty $wl AutoAdminLogon '1'
Set-ItemProperty $wl DefaultUserName $cred.WIN_USER
Set-ItemProperty $wl DefaultPassword $cred.WIN_PASS
Set-ItemProperty $wl DefaultDomainName $env:COMPUTERNAME
Remove-ItemProperty $wl AutoLogonCount -ErrorAction SilentlyContinue
# no lock screen / screen saver lock after idle
New-Item 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization' -Force | Out-Null
Set-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization' NoLockScreen 1 -Type DWord
Set-ItemProperty 'HKCU:\Control Panel\Desktop' ScreenSaveActive '0'
Log 'autologon configured'

# --- Power: never sleep, no hibernate, no monitor-off -----------------------------------
powercfg /hibernate off
foreach ($s in 'standby-timeout-ac','standby-timeout-dc','monitor-timeout-ac','monitor-timeout-dc','hibernate-timeout-ac','hibernate-timeout-dc','disk-timeout-ac') { powercfg /change $s 0 }
Log 'power configured'

# --- Windows Update: no automatic restarts, notify before download ------------------------
$au = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU'
New-Item $au -Force | Out-Null
Set-ItemProperty $au NoAutoRebootWithLoggedOnUsers 1 -Type DWord
Set-ItemProperty $au AUOptions 2 -Type DWord
Set-ItemProperty $au NoAutoUpdate 0 -Type DWord
New-Item 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' -Force | Out-Null
Set-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' SetActiveHours 1 -Type DWord -ErrorAction SilentlyContinue
Set-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' ActiveHoursStart 0 -Type DWord
Set-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' ActiveHoursEnd 23 -Type DWord
Log 'windows update configured'

# --- OpenSSH Server ------------------------------------------------------------------------
$svc = Get-Service sshd -ErrorAction SilentlyContinue
if (-not $svc) {
  Log 'sshd missing: trying the inbox capability'
  try {
    $cap = Get-WindowsCapability -Online -Name 'OpenSSH.Server*' | Select-Object -First 1
    Log ("capability: {0} {1}" -f $cap.Name, $cap.State)
    if ($cap.State -ne 'Installed') {
      $job = Start-Job { param($n) Add-WindowsCapability -Online -Name $n } -ArgumentList $cap.Name
      if (-not (Wait-Job $job -Timeout 900)) { Log 'capability install timed out'; Stop-Job $job }
      Receive-Job $job | Out-String | Write-Output
    }
  } catch { Log "capability install failed: $_" }
  $svc = Get-Service sshd -ErrorAction SilentlyContinue
}
if (-not $svc) {
  Log 'sshd still missing: installing the Win32-OpenSSH MSI from the setup stick'
  Start-Process msiexec.exe -Wait -ArgumentList '/i', "$here\OpenSSH-Win64.msi", '/qn', '/norestart', '/l*v', "$here\openssh-msi.log"
  $svc = Get-Service sshd -ErrorAction SilentlyContinue
}
if ($svc) {
  Log ("sshd present: {0}" -f (Get-CimInstance Win32_Service -Filter "Name='sshd'").PathName)
  Set-Service sshd -StartupType Automatic
  Start-Service sshd   # generates host keys and C:\ProgramData\ssh\sshd_config
  New-Item 'HKLM:\SOFTWARE\OpenSSH' -Force | Out-Null
  Set-ItemProperty 'HKLM:\SOFTWARE\OpenSSH' DefaultShell 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'
  $ak = 'C:\ProgramData\ssh\administrators_authorized_keys'
  Copy-Item "$here\authorized_key.pub" $ak -Force
  icacls.exe $ak /inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F' | Out-Null
  Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -DisplayName 'OpenSSH Server (sshd)' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22 -Profile Any | Out-Null
  Restart-Service sshd
  Log ("sshd status: {0}" -f (Get-Service sshd).Status)
} else {
  Log 'ERROR: no sshd'
}

# --- cleanup of secrets from the setup copy --------------------------------------------------
Remove-Item "$here\credentials.txt", "$here\autounattend.xml", "$here\OpenSSH-Win64.msi" -Force -ErrorAction SilentlyContinue
Set-Content C:\op-setup\done.txt (Get-Date -Format s)
Log 'done'
