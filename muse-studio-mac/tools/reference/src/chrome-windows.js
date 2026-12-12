"use strict";
const { spawn } = require("node:child_process");
const windowCode = `
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class MuseWindows {
  public delegate bool Callback(IntPtr handle, IntPtr data);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool EnumWindows(Callback callback, IntPtr data);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr handle, StringBuilder name, int count);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr handle, int command);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr handle);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr handle);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr handle, int left, int top, int width, int height, bool repaint);
  [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint action, uint param, out Rect rect, uint flags);
  public static int Apply(int[] pids, bool visible) {
    var allowed = new HashSet<int>(pids);
    int count = 0;
    int failed = 0;
    Rect area;
    if (!SystemParametersInfo(48, 0, out area, 0)) throw new Exception("Cannot read work area");
    int columns = Math.Max(1, (area.Right - area.Left) / 446);
    int rows = Math.Max(1, (area.Bottom - area.Top) / 356);
    EnumWindows(delegate(IntPtr handle, IntPtr data) {
      uint pid;
      GetWindowThreadProcessId(handle, out pid);
      if (!allowed.Contains((int)pid)) return true;
      var name = new StringBuilder(256);
      GetClassName(handle, name, 256);
      if (name.ToString() != "Chrome_WidgetWin_1") return true;
      ShowWindow(handle, visible ? 9 : 0);
      if (visible) {
        MoveWindow(handle, area.Left + (count % columns) * 446, area.Top + ((count / columns) % rows) * 356,
          Math.Min(440, area.Right - area.Left), Math.Min(350, area.Bottom - area.Top), true);
        SetForegroundWindow(handle);
      }
      if (IsWindowVisible(handle) == visible) count++;
      else failed++;
      return true;
    }, IntPtr.Zero);
    if (failed > 0) throw new Exception("Some Chrome windows did not change visibility");
    return count;
  }
}`;
function visibilityScript(ports, visible, processIds = null) {
  if (processIds !== null && (!processIds.length || processIds.some(pid => !Number.isInteger(pid) || pid <= 0))) throw new Error("Invalid Chrome process IDs");
  if (!ports.length || ports.some(port => !Number.isInteger(port) || port < 1 || port > 65535)) throw new Error("Invalid Chrome ports");
  return `
$ErrorActionPreference = 'Stop'
$code = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(windowCode).toString("base64")}'))
Add-Type -TypeDefinition $code
$ports = @(${ports.join(",")})
$processIds = @(Get-CimInstance Win32_Process | Where-Object {
  $_.Name -in @('chrome.exe','msedge.exe') -and $_.CommandLine -match '--remote-debugging-port=([0-9]+)(?= |$)' -and
  $ports -contains [int]$Matches[1] ${processIds === null ? "" : `-and @(${processIds.join(",")}) -contains [int]$_.ProcessId`}
} | ForEach-Object { [int]$_.ProcessId })
if ($processIds.Count -eq 0) { Write-Output 0 } else {
  [MuseWindows]::Apply([int[]]$processIds, $${visible ? "true" : "false"})
}
`;
}
async function setChromeVisibility(ports, visible, processIds = null) {
  const script = visibilityScript(ports, visible, processIds);
  return new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script], {
      windowsHide: true, stdio: ["ignore", "pipe", "pipe"]
    });
    let output = "";
    let errors = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("Chrome window operation timed out")); }, 12000);
    child.stdout.on("data", chunk => { output += chunk; });
    child.stderr.on("data", chunk => { errors += chunk; });
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", exitCode => {
      clearTimeout(timer);
      if (exitCode !== 0 || !/^[0-9]+$/.test(output.trim())) reject(new Error(errors.trim() || "Cannot update Chrome windows"));
      else resolve(Number(output.trim()));
    });
  });
}
module.exports = { visibilityScript, setChromeVisibility };
