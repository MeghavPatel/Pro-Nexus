$WshShell = New-Object -ComObject WScript.Shell
$DesktopPath = [Environment]::GetFolderPath("Desktop")
$ShortcutPath = Join-Path $DesktopPath "NEXUS AI.lnk"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$NexusExe = Join-Path $RootDir "NEXUS.exe"
$ElectronExe = Join-Path $RootDir "desktop\node_modules\electron\dist\electron.exe"

$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
if (Test-Path $NexusExe) {
    $Shortcut.TargetPath = $NexusExe
    $Shortcut.Arguments = ""
    $Shortcut.WorkingDirectory = $RootDir
} else {
    $Shortcut.TargetPath = $ElectronExe
    $Shortcut.Arguments = "."
    $Shortcut.WorkingDirectory = (Join-Path $RootDir "desktop")
}
$IconPath = Join-Path $RootDir "desktop\assets\nexus.ico"
if (Test-Path $IconPath) {
    $Shortcut.IconLocation = "$IconPath,0"
} elseif (Test-Path $NexusExe) {
    $Shortcut.IconLocation = "$NexusExe,0"
} elseif (Test-Path $ElectronExe) {
    $Shortcut.IconLocation = "$ElectronExe,0"
}
$Shortcut.Description = "Launch NEXUS Local AI Desktop Workspace"
$Shortcut.Save()
Write-Output "Created desktop shortcut at: $ShortcutPath"
