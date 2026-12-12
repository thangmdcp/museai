"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");

function managedBrowser(record, dataDirectories) {
  if (!["chrome.exe", "msedge.exe"].includes(String(record.Name).toLowerCase())) return null;
  const command = String(record.CommandLine || "");
  if (/(?:^|\s)--type=/.test(command)) return null;
  const portMatch = command.match(/(?:^|\s)--remote-debugging-port=([0-9]+)(?=\s|$)/);
  const profileMatch = command.match(/(?:^|\s)(?:"--user-data-dir=([^"]+)"|--user-data-dir="([^"]+)"|--user-data-dir=([^\s"]+))(?=\s|$)/);
  const port = Number(portMatch?.[1]);
  const pid = Number(record.ProcessId);
  if (!profileMatch || !Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(pid) || pid <= 0) return null;
  const profile = path.win32.resolve(profileMatch[1] || profileMatch[2] || profileMatch[3]).toLowerCase();
  const matched = dataDirectories.some(directory => {
    const relative = path.win32.relative(path.win32.resolve(directory).toLowerCase(), profile);
    return relative === "chrome-visible-profile" || /^chrome-profiles\\profile_[0-9]+$/.test(relative);
  });
  return matched ? { port, pid, profile } : null;
}

async function findManagedBrowsers(dataDirectories) {
  if (process.platform !== "win32") return [];
  const directories = dataDirectories.filter(directory => fs.existsSync(directory));
  const script = "@(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object { $_.Name -in @('chrome.exe','msedge.exe') } | Select-Object Name,ProcessId,CommandLine) | ConvertTo-Json -Compress";
  const output = await new Promise((resolve, reject) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 10000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => error ? reject(error) : resolve(stdout));
  });
  const data = JSON.parse(output.trim() || "[]");
  return (Array.isArray(data) ? data : [data]).map(record => managedBrowser(record, directories)).filter(Boolean);
}
module.exports = { managedBrowser, findManagedBrowsers };
