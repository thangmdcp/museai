"use strict";

const path = require("node:path");
const fs = require("node:fs");

function externalUrl(value) {
  if (typeof value !== "string" || value.length > 4096) throw new Error("Invalid URL");
  const parsed = new URL(value);
  if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error("Only HTTP(S) links are allowed");
  }
  return parsed.href;
}

function trustedSender(event, window, baseUrl) {
  return Boolean(window && !window.isDestroyed() &&
    event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame &&
    event.senderFrame.url === `${baseUrl}/`);
}

function exportSource(mediaDir, filename) {
  if (typeof filename !== "string" || !filename || filename !== path.basename(filename) ||
      /[\\/:\x00-\x1f]/.test(filename) || filename === "." || filename === "..") {
    throw new Error("Invalid media filename");
  }
  const root = fs.realpathSync(mediaDir);
  const source = fs.realpathSync(path.join(root, filename));
  if (path.dirname(source) !== root || !fs.statSync(source).isFile()) {
    throw new Error("Media path escapes export directory");
  }
  return source;
}

module.exports = { externalUrl, trustedSender, exportSource };
