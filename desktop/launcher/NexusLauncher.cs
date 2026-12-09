using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class NexusLauncher
{
    [STAThread]
    private static void Main()
    {
        string rootDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
        string desktopDir = Path.Combine(rootDir, "desktop");
        string electronExe = Path.Combine(desktopDir, "node_modules", "electron", "dist", "electron.exe");
        string mainJs = Path.Combine(desktopDir, "dist", "main.js");

        if (!File.Exists(electronExe))
        {
            MessageBox.Show(
                "Electron runtime not found at:\n" + electronExe + "\n\nRun 'npm install' inside the desktop folder first.",
                "NEXUS Launcher",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            return;
        }

        if (!File.Exists(mainJs))
        {
            MessageBox.Show(
                "Desktop bundle not built at:\n" + mainJs + "\n\nRun 'npm run build' inside the desktop folder first.",
                "NEXUS Launcher",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            return;
        }

        var psi = new ProcessStartInfo
        {
            FileName = electronExe,
            Arguments = ".",
            WorkingDirectory = desktopDir,
            UseShellExecute = false
        };

        // Ensure IDE-inherited ELECTRON_RUN_AS_NODE never turns Electron into plain Node.js
        psi.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");

        Process.Start(psi);
    }
}
