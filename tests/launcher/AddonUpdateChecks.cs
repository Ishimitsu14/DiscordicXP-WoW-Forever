using System.Diagnostics;
using System.IO;
using DiscodicXP.Launcher;

internal static class AddonUpdateChecks
{
    public static void Run(string root, Action<bool, string> check, Action<Action, string> throws)
    {
        var game = Path.Combine(root, "live-addon-update");
        var addons = Path.Combine(game, "Interface", "AddOns");
        var prepared = Path.Combine(root, "prepared-live-addon");
        Directory.CreateDirectory(addons);
        Directory.CreateDirectory(prepared);
        File.WriteAllText(Path.Combine(prepared, "build.json"), "{\"addon\":\"DiscodicXP\",\"version\":\"0.5.5\"}");
        File.WriteAllText(Path.Combine(prepared, "DiscodicXP.toc"), "## Interface: 16001\nCore.lua\n");
        File.WriteAllText(Path.Combine(prepared, "Core.lua"), "original code");
        File.WriteAllText(Path.Combine(prepared, "header.tga"), "original image");
        check(AddonInstaller.RequiresRestart(addons, prepared), "first installation requires a client restart");
        AddonInstaller.Install(addons, prepared, "0.5.5");
        File.WriteAllText(Path.Combine(prepared, "Core.lua"), "updated code");
        check(!AddonInstaller.RequiresRestart(addons, prepared), "existing Lua updates can apply through reload");
        File.WriteAllText(Path.Combine(prepared, "New.lua"), "new code");
        check(AddonInstaller.RequiresRestart(addons, prepared), "new files require a client restart");
        File.Delete(Path.Combine(prepared, "New.lua"));
        File.WriteAllText(Path.Combine(prepared, "header.tga"), "updated image");
        check(AddonInstaller.RequiresRestart(addons, prepared), "changed cached resources require a client restart");
        File.WriteAllText(Path.Combine(prepared, "header.tga"), "original image");
        var progress = Path.Combine(game, "WTF", "progress.lua");
        Directory.CreateDirectory(Path.GetDirectoryName(progress)!);
        File.WriteAllText(progress, "saved progress");
        var executable = Path.Combine(root, "WoW-AddonUpdateCheck.exe");
        File.Copy(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "cmd.exe"), executable);
        using var process = Process.Start(new ProcessStartInfo(executable, "/D /Q /K")
        {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true,
            RedirectStandardOutput = true, RedirectStandardError = true
        }) ?? throw new InvalidOperationException("Cannot start the running-game fixture.");
        try
        {
            check(SpinWait.SpinUntil(AddonInstaller.GameIsRunning, TimeSpan.FromSeconds(5)), "running-game fixture is detected");
            var backup = AddonInstaller.Install(addons, prepared, "0.5.5");
            check(File.ReadAllText(Path.Combine(addons, "DiscodicXP", "Core.lua")) == "updated code", "addon updates while a WoW process is running");
            check(File.ReadAllText(Path.Combine(backup, "Core.lua")) == "original code", "live update retains the previous addon");
            check(File.ReadAllText(progress) == "saved progress", "live update preserves character progress");
            throws(ProgressFiles.EnsureClosed, "progress sync still requires WoW to be closed");
        }
        finally
        {
            if (!process.HasExited)
            {
                process.StandardInput.WriteLine("exit");
                if (!process.WaitForExit(5000)) { process.Kill(); process.WaitForExit(); }
            }
        }
    }
}
