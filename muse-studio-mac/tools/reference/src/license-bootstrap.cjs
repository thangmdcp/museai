"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createOnlineLicense } = require("./online-license.cjs");

function lockedLicense(message) {
  const check = () => ({ valid: false, machine: "", message });
  return { check, refresh: async () => check(), activate: async () => check() };
}
function createDesktopLicense({ rootDir, storageDir, safeStorage, packaged, smoke = false }) {
  if (smoke && !packaged) {
    const check = () => ({ valid: true, development: true, message: "Smoke test" });
    return { check, refresh: async () => check(), activate: async () => check() };
  }
  try {
    const config = JSON.parse(fs.readFileSync(path.join(rootDir, "license", "client-config.json"), "utf8"));
    if (config.enabled === false && !packaged) {
      const check = () => ({ valid: true, development: true, message: "Ban phat trien - chua bat license online" });
      return { check, refresh: async () => check(), activate: async () => check() };
    }
    if (config.enabled !== true) throw new Error("Ban phat hanh chua cau hinh license Muse.");
    return createOnlineLicense({ root: storageDir, endpoint: config.endpoint,
      publicKey: fs.readFileSync(path.join(rootDir, "license", "public-key.pem"), "utf8"), safeStorage });
  } catch {
    return lockedLicense("Chua cau hinh server license Muse. Lien he ho tro 0986.654.831.");
  }
}
module.exports = { createDesktopLicense, lockedLicense };

