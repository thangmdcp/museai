"use strict";

const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");
const { MuseServer } = require("../src/server");
const { Store } = require("../src/store");
const { createStandardAccess } = require("../src/standard-access.cjs");
const { externalUrl, trustedSender, exportSource } = require("../src/security");

let mainWindow = null;
let museServer = null;
let selectedDownloadDirectory = null;
let exitApproved = false;
let exitPending = false;
const isSmokeTest = !app.isPackaged && process.argv.includes("--smoke-test");
app.setName("Muse Studio");
if (!isSmokeTest) {
  app.setPath("userData", path.join(app.getPath("appData"), "Muse Studio Standard"));
}
let smokeDirectory = null;
if (isSmokeTest) {
  smokeDirectory = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "muse-electron-test-"));
  app.setPath("userData", path.join(smokeDirectory, "user-data"));
}

function handleTrusted(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!trustedSender(event, mainWindow, museServer?.baseUrl)) {
      throw new Error("Untrusted IPC sender");
    }
    return handler(event, ...args);
  });
}

function resolveDataDir() {
  const localDir = path.resolve(__dirname, "..", "data");
  try {
    if (!app.isPackaged) {
      fs.mkdirSync(localDir, { recursive: true });
      return localDir;
    }
  } catch (_err) {
    // fallback
  }

  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portableDir) {
    try {
      const d = path.join(portableDir, "embong-muse-data");
      fs.mkdirSync(d, { recursive: true });
      return d;
    } catch (_err) {
      // fallback
    }
  }

  try {
    const exeDir = path.dirname(process.execPath);
    const parentDataDir = path.resolve(exeDir, "..", "embong-muse-data");
    if (fs.existsSync(parentDataDir) || path.basename(exeDir).toLowerCase().includes("unpacked")) {
      fs.mkdirSync(parentDataDir, { recursive: true });
      return parentDataDir;
    }
  } catch (_err) {
    // fallback
  }

  const userDir = path.join(app.getPath("userData"), "data");
  fs.mkdirSync(userDir, { recursive: true });
  return userDir;
}

async function createMainWindow() {
  const dataDir = isSmokeTest ? path.join(smokeDirectory, "data") : resolveDataDir();
  if (!safeStorage.isEncryptionAvailable()) throw new Error("OS secret storage is unavailable");
  const store = new Store(dataDir, {
    encrypt: (text) => safeStorage.encryptString(text).toString("base64"),
    decrypt: (text) => safeStorage.decryptString(Buffer.from(text, "base64")),
  });
  const license = createStandardAccess();
  await license.refresh();
  museServer = new MuseServer({
    license,
    rootDir: path.resolve(__dirname, ".."),
    dataDir,
    port: isSmokeTest ? 0 : Number(process.env.MUSE_PORT || 18638),
    store,
    engine: isSmokeTest ? new (require("../tests/fake-engine.cjs").FakeEngine)() : undefined,
    managedDataDirectories: [dataDir, path.join(app.getPath("userData"), "data"),
      ...(!app.isPackaged && !isSmokeTest ? ["", "rebuilt.4", "rebuilt.5"].map(version =>
        path.resolve(__dirname, "..", "dist", version, "embong-muse-data")) : [])],
  });
  const baseUrl = await museServer.start();

  mainWindow = new BrowserWindow({
    width: 1520,
    height: 930,
    minWidth: 1120,
    minHeight: 700,
    show: !isSmokeTest,
    title: "Muse Studio",
    backgroundColor: "#f0f2f5",
    icon: path.join(__dirname, "assets", "icon.ico"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: "muse-secure-ui",
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try { shell.openExternal(externalUrl(url)).catch(() => {}); } catch (_err) {}
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url !== `${baseUrl}/`) event.preventDefault();
  });
  const permissionAllowed = (contents, permission) => permission === "clipboard-sanitized-write" &&
    contents === mainWindow?.webContents && contents.getURL() === `${baseUrl}/`;
  mainWindow.webContents.session.setPermissionRequestHandler((contents, permission, callback) => callback(permissionAllowed(contents, permission)));
  mainWindow.webContents.session.setPermissionCheckHandler(permissionAllowed);
  if (isSmokeTest) {
    mainWindow.webContents.session.webRequest.onBeforeRequest((details, callback) => {
      callback({ cancel: !details.url.startsWith(`${baseUrl}/`) && !details.url.startsWith("data:") });
    });
  }
  await mainWindow.webContents.session.cookies.set({
    url: baseUrl,
    name: "muse_admin",
    value: museServer.adminToken,
    httpOnly: true,
    sameSite: "strict",
    path: "/",
  });

  await mainWindow.loadURL(baseUrl);

  if (isSmokeTest) {
    setTimeout(async () => {
      try {
        await require("../tests/electron-smoke.cjs").verify(mainWindow, museServer, store);
      } catch (err) {
        console.error("Smoke test error:", err);
        await museServer.stop();
        app.exit(1);
        return;
      }
      await museServer.stop();
      app.quit();
    }, 1500);
  }

  mainWindow.on("close", event => {
    if (!exitApproved) {
      event.preventDefault();
      requestShutdown();
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

handleTrusted("embong:open-media-folder", async () => {
  if (museServer && museServer.store && museServer.store.mediaDir) {
    await shell.openPath(museServer.store.mediaDir);
    return { ok: true, path: museServer.store.mediaDir };
  }
  return { ok: false };
});

handleTrusted("embong:open-external", async (_evt, url) => {
  if (url && typeof url === "string") {
    await shell.openExternal(externalUrl(url));
    return { ok: true };
  }
  return { ok: false };
});

handleTrusted("embong:choose-download-folder", async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: "Chá»n thÆ° má»¥c lÆ°u Video / áº¢nh hÃ ng loáº¡t",
    properties: ["openDirectory", "createDirectory"],
  });
  if (res.canceled || !res.filePaths.length) return { canceled: true };
  selectedDownloadDirectory = fs.realpathSync(res.filePaths[0]);
  return { canceled: false, folderPath: res.filePaths[0] };
});

handleTrusted("embong:export-media-files", async (_evt, { filenames = [], targetDir = "" }) => {
  if (!museServer || !targetDir) return { ok: false, error: "Thiáº¿u thÆ° má»¥c Ä‘Ã­ch" };
  let copied = 0;
  if (!Array.isArray(filenames) || filenames.length > 500 ||
      !selectedDownloadDirectory || fs.realpathSync(targetDir) !== selectedDownloadDirectory) {
    throw new Error("Choose the export folder using the native dialog first");
  }
  for (const name of filenames) {
    const src = exportSource(museServer.store.mediaDir, name);
    const dest = path.join(selectedDownloadDirectory, name);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
      copied += 1;
    }
  }
  await shell.openPath(targetDir);
  return { ok: true, copied };
});

app.whenReady().then(() => {
  createMainWindow().catch((err) => {
    console.error("Failed to launch Muse Studio:", err);
    app.exit(1);
  });
});

async function requestShutdown() {
  if (exitPending || exitApproved) return;
  exitPending = true;
  try {
    const engine = museServer?.engine;
    const busy = engine && (engine.activeCount > 0 || engine.busyTabIds?.size > 0 || engine.keepaliveRunning);
    if (busy && !isSmokeTest) {
      const choice = await dialog.showMessageBox(mainWindow, {
        type: "warning", title: "Muse Studio", buttons: ["Tiáº¿p tá»¥c cháº¡y", "Dá»«ng tÃ¡c vá»¥ vÃ  thoÃ¡t"],
        defaultId: 0, cancelId: 0,
        message: "CÃ³ tÃ¡c vá»¥ Ä‘ang cháº¡y. ThoÃ¡t Muse Studio sáº½ dá»«ng tÃ¡c vá»¥ vÃ  Ä‘Ã³ng Chrome cá»§a tool."
      });
      if (choice.response !== 1) return;
    }
    const result = typeof engine?.shutdown === "function" ? await engine.shutdown() : { ok: true };
    if (!result.ok) throw new Error(result.error || "Some managed Chrome windows could not be closed. Please retry.");
    await museServer?.stop();
    exitApproved = true;
    app.quit();
  } catch (error) {
    console.error("Shutdown failed:", error);
    if (isSmokeTest) app.exit(1);
    else dialog.showErrorBox("Muse Studio", "ChÆ°a Ä‘Ã³ng Ä‘Æ°á»£c Chrome. App váº«n má»Ÿ Ä‘á»ƒ báº¡n thá»­ láº¡i.\n" + error.message);
  } finally {
    exitPending = false;
  }
}

app.on("before-quit", event => {
  if (!exitApproved) {
    event.preventDefault();
    requestShutdown();
  }
});
app.on("window-all-closed", () => { if (exitApproved) app.quit(); else requestShutdown(); });

