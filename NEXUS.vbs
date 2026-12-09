Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
RootDir = fso.GetParentFolderName(WScript.ScriptFullName)
NexusExe = fso.BuildPath(RootDir, "NEXUS.exe")
DesktopDir = fso.BuildPath(RootDir, "desktop")
ElectronExe = fso.BuildPath(DesktopDir, "node_modules\electron\dist\electron.exe")

If fso.FileExists(NexusExe) Then
    WshShell.Run """" & NexusExe & """", 1, False
Else
    WshShell.CurrentDirectory = DesktopDir
    Set env = WshShell.Environment("PROCESS")
    On Error Resume Next
    env.Remove "ELECTRON_RUN_AS_NODE"
    On Error GoTo 0
    WshShell.Run """" & ElectronExe & """ .", 1, False
End If
