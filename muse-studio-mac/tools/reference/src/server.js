"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Store } = require("./store");
const { MuseEngine, resolveModel, findChromeBinary } = require("./engine");
const { exportSource } = require("./security");
const { lockedLicense } = require("./license-bootstrap.cjs");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

/**
 * Pure Node.js ZIP builder (Store method) for packaging Chrome Extension on the fly
 */
function buildZipBuffer(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
      crc ^= buf[i];
      for (let j = 0; j < 8; j += 1) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, "utf-8");
    const dataBuf = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, "utf-8");
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    localParts.push(localHeader, dataBuf);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBuf.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function parseMultipart(buffer, boundary) {
  const fields = {};
  const files = [];
  const sep = `--${boundary}`;
  const raw = buffer.toString("latin1");
  const parts = raw.split(sep).slice(1, -1);

  for (const part of parts) {
    const trimmed = part.replace(/^\r\n/, "").replace(/\r\n$/, "");
    const headerEnd = trimmed.indexOf("\r\n\r\n");
    if (headerEnd < 0) continue;
    const headerText = trimmed.slice(0, headerEnd);
    const bodyLatin1 = trimmed.slice(headerEnd + 4);
    const bodyBuf = Buffer.from(bodyLatin1, "latin1");

    const nameMatch = headerText.match(/name="([^"]+)"/i);
    const filenameMatch = headerText.match(/filename="([^"]+)"/i);
    const ctMatch = headerText.match(/Content-Type:\s*([^\r\n]+)/i);
    const fieldName = nameMatch ? nameMatch[1] : "file";

    if (filenameMatch) {
      files.push({
        fieldName,
        filename: Buffer.from(filenameMatch[1], "latin1").toString("utf-8"),
        mime: ctMatch ? ctMatch[1].trim() : "application/octet-stream",
        buffer: bodyBuf,
        b64: bodyBuf.toString("base64"),
      });
    } else {
      fields[fieldName] = bodyBuf.toString("utf-8");
    }
  }
  return { fields, files };
}

class MuseServer {
  constructor(options = {}) {
    this.rootDir = options.rootDir || path.resolve(__dirname, "..");
    this.dataDir = options.dataDir || path.join(this.rootDir, "data");
    this.desktopDir = path.join(this.rootDir, "desktop");
    this.store = options.store || new Store(this.dataDir);
    this.engine = options.engine || new MuseEngine(this.store, options);
    this.host = "127.0.0.1";
    this.port =
      options.port !== undefined
        ? Number(options.port)
        : Number(this.store.settings.port || 18638);
    this.server = null;
    this.asyncJobs = new Map();
    this.adminToken = options.adminToken || crypto.randomBytes(32).toString("hex");
    this.loginFailures = 0;
    this.loginBlockedUntil = 0;
    this.license = options.license || lockedLicense("License required. Open the desktop app to activate.");
    this.licenseTimer = null;
    this.engine.licenseCheck = () => this.license.check().valid;
  }

  get baseUrl() {
    return `http://127.0.0.1:${this.port}`;
  }

  async start() {
    if (this.server) return this.baseUrl;
    this._syncLicense();
    this.licenseTimer = setInterval(() => {
      this.license.refresh().then(() => this._syncLicense()).catch(() => this._syncLicense());
    }, 6 * 60 * 60 * 1000);
    this.licenseTimer.unref();

    let retries = 0;
    await new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        this._handleRequest(req, res).catch((err) => {
          console.error("[MuseServer] Request error:", err);
          if (!res.headersSent) {
            this._sendJson(res, 500, {
              error: { message: "Internal server error", type: "server_error" },
            });
          }
        });
      });

      srv.on("error", (err) => {
        if ((err.code === "EADDRINUSE" || err.code === "EACCES") && retries < 20) {
          retries += 1;
          this.port = retries > 10 ? 0 : this.port + 17;
          srv.listen(this.port, this.host);
        } else {
          reject(err);
        }
      });

      srv.listen(this.port, this.host, () => {
        const addr = srv.address();
        if (addr && typeof addr === "object") {
          this.port = addr.port;
        }
        this.server = srv;
        resolve();
      });
    });

    return this.baseUrl;
  }

  _syncLicense() {
    if (this.license.check().valid) {
      if (!this.engine.keepaliveTimer) this.engine.startKeepaliveLoop();
    } else if (this.engine.keepaliveTimer) {
      clearInterval(this.engine.keepaliveTimer);
      this.engine.keepaliveTimer = null;
    }
  }

  async stop() {
    clearInterval(this.licenseTimer);
    if (this.engine.keepaliveTimer) {
      clearInterval(this.engine.keepaliveTimer);
      this.engine.keepaliveTimer = null;
    }
    if (!this.server) return;
    const server = this.server;
    this.server = null;
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  _sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(body);
  }

  async _readBodyBuffer(req, maxBytes = 250 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      req.on("data", (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          reject(new Error("Payload too large"));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    });
  }

  async _readJson(req) {
    const buf = await this._readBodyBuffer(req, 32 * 1024 * 1024);
    if (!buf.length) return {};
    try {
      return JSON.parse(buf.toString("utf-8"));
    } catch (_err) {
      return {};
    }
  }

  _checkApiKey(req) {
    const configured = this.store.settings.apiKey;
    const match = /^Bearer ([^\s]+)$/i.exec(String(req.headers.authorization || ""));
    return Boolean(configured && match && this._tokenEquals(match[1], configured));
  }

  _tokenEquals(actual, expected) {
    const left = Buffer.from(String(actual));
    const right = Buffer.from(String(expected));
    return left.length === right.length && crypto.timingSafeEqual(left, right);
  }

  _hasAdminSession(req) {
    const match = /(?:^|;\s*)muse_admin=([a-f0-9]+)(?:;|$)/.exec(String(req.headers.cookie || ""));
    return Boolean(match && this._tokenEquals(match[1], this.adminToken));
  }

  _isExtensionImport(req, pathname) {
    return pathname === "/admin/accounts" && req.method === "POST" &&
      this._checkApiKey(req) &&
      (!req.headers.origin || /^chrome-extension:\/\/[a-p]{32}$/.test(String(req.headers.origin)));
  }

  _originAllowed(req, pathname) {
    const origin = String(req.headers.origin || "");
    return !origin || origin === this.baseUrl || this._isExtensionImport(req, pathname);
  }

  _mediaSignature(filename, expires) {
    return crypto.createHmac("sha256", this.adminToken).update(`${filename}\n${expires}`).digest("hex");
  }

  _mediaUrl(mediaPath) {
    const filename = path.basename(decodeURIComponent(new URL(mediaPath, this.baseUrl).pathname));
    const expires = Math.floor(Date.now() / 1000) + 3600;
    return `${this.baseUrl}/v1/media/${encodeURIComponent(filename)}?expires=${expires}&signature=${this._mediaSignature(filename, expires)}`;
  }

  _hasSignedMediaAccess(parsedUrl) {
    if (!parsedUrl.pathname.startsWith("/v1/media/")) return false;
    const filename = path.basename(decodeURIComponent(parsedUrl.pathname.slice("/v1/media/".length)));
    const expires = Number(parsedUrl.searchParams.get("expires") || 0);
    const signature = String(parsedUrl.searchParams.get("signature") || "");
    return Number.isSafeInteger(expires) && expires >= Math.floor(Date.now() / 1000) &&
      expires <= Math.floor(Date.now() / 1000) + 3700 && /^[a-f0-9]{64}$/.test(signature) &&
      this._tokenEquals(signature, this._mediaSignature(filename, expires));
  }

  async _handleRequest(req, res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    if (req.headers.host !== `127.0.0.1:${this.port}`) {
      return this._sendJson(res, 403, { error: "Invalid host" });
    }
    const parsedUrl = new URL(req.url || "/", this.baseUrl);
    const pathname = parsedUrl.pathname;
    const origin = String(req.headers.origin || "");
    const extensionImport = this._isExtensionImport(req, pathname);
    if (req.method === "OPTIONS") {
      if (pathname !== "/admin/accounts" || !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) {
        return this._sendJson(res, 403, { error: "Cross-origin access denied" });
      }
      res.writeHead(204, {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
      });
      res.end();
      return;
    }
    if (!this._originAllowed(req, pathname)) {
      return this._sendJson(res, 403, { error: "Cross-origin access denied" });
    }
    if (extensionImport && origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    const adminSession = this._hasAdminSession(req);
    if (req.method === "GET" && ["/", "/admin", "/index.html"].includes(pathname) && !adminSession) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end('<!doctype html><html lang="en"><meta charset="utf-8"><title>Muse Studio Login</title><h1>Muse Studio</h1><p>Enter the admin token printed by the local server. API keys cannot open the admin UI.</p><form action="/auth/login" method="post"><label>Admin token <input name="token" type="password" autocomplete="off" required></label><button type="submit">Sign in</button></form></html>');
      return;
    }
    if (req.method === "POST" && pathname === "/auth/login") {
      if (Date.now() < this.loginBlockedUntil) return this._sendJson(res, 429, { error: "Try again later" });
      const body = await this._readBodyBuffer(req, 4096);
      const token = new URLSearchParams(body.toString("utf8")).get("token");
      if (!token || !this._tokenEquals(token, this.adminToken)) {
        if (++this.loginFailures >= 5) {
          this.loginBlockedUntil = Date.now() + 30000;
          this.loginFailures = 0;
        }
        return this._sendJson(res, 401, { error: "Invalid admin token" });
      }
      this.loginFailures = 0;
      res.writeHead(303, { "Location": "/", "Set-Cookie": `muse_admin=${this.adminToken}; HttpOnly; SameSite=Strict; Path=/` });
      res.end();
      return;
    }
    const apiAccess = pathname.startsWith("/v1/") && this._checkApiKey(req);
    const mediaAccess = req.method === "GET" && this._hasSignedMediaAccess(parsedUrl);
    if (!adminSession && !apiAccess && !extensionImport && !mediaAccess) {
      return this._sendJson(res, 401, { error: "Authentication required" });
    }
    if (req.method === "POST" && pathname === "/auth/logout") {
      res.setHeader("Set-Cookie", "muse_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
      return this._sendJson(res, 200, { ok: true });
    }

    // Static UI routes
    if (req.method === "GET" && (pathname === "/" || pathname === "/admin" || pathname === "/index.html")) {
      const htmlPath = path.join(this.desktopDir, "index.html");
      if (fs.existsSync(htmlPath)) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(fs.readFileSync(htmlPath));
        return;
      }
    }

    if (req.method === "GET" && (pathname === "/styles.css" || pathname === "/renderer.js")) {
      const filePath = path.join(this.desktopDir, pathname.slice(1));
      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "text/plain" });
        res.end(fs.readFileSync(filePath));
        return;
      }
    }

    if (req.method === "GET" && pathname.startsWith("/assets/")) {
      const safeName = path.basename(pathname);
      const assetPath = path.join(this.desktopDir, "assets", safeName);
      if (fs.existsSync(assetPath)) {
        const ext = path.extname(assetPath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        res.end(fs.readFileSync(assetPath));
        return;
      }
    }

    if (pathname.startsWith("/admin/license/")) {
      if (!adminSession) return this._sendJson(res, 403, { error: "Admin session required" });
      if (pathname === "/admin/license/status" && req.method === "GET") {
        return this._sendJson(res, 200, this.license.check());
      }
      if (pathname === "/admin/license/activate" && req.method === "POST") {
        let body;
        try { body = JSON.parse((await this._readBodyBuffer(req, 2048)).toString("utf8")); }
        catch { return this._sendJson(res, 400, { error: "Invalid license request" }); }
        const status = await this.license.activate(body?.key);
        this._syncLicense();
        return this._sendJson(res, 200, status);
      }
      if (pathname === "/admin/license/refresh" && req.method === "POST") {
        const status = await this.license.refresh();
        this._syncLicense();
        return this._sendJson(res, 200, status);
      }
      return this._sendJson(res, 404, { error: "Not found" });
    }
    const safeLicenseAction = req.method === "GET" && !pathname.startsWith("/v1/") && !/\/accounts\/[^/]+\/quota$/.test(pathname) ||
      req.method === "POST" && ["/admin/chrome/close", "/admin/chrome/hide", "/admin/chrome/show", "/admin/batch-rows"].includes(pathname);
    if (!safeLicenseAction && !this.license.check().valid) {
      this._syncLicense();
      return this._sendJson(res, 423, { error: { type: "license_required", message: "License Muse da het han hoac chua kich hoat." } });
    }

    // Media file serving
    if (req.method === "GET" && pathname.startsWith("/v1/media/")) {
      const filename = decodeURIComponent(pathname.slice("/v1/media/".length));
      let fullPath;
      try {
        fullPath = exportSource(this.store.mediaDir, filename);
      } catch (_error) {
        return this._sendJson(res, 404, { error: "Media file not found" });
      }
      const ext = path.extname(fullPath).toLowerCase();
      const stat = fs.statSync(fullPath);
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Content-Length": stat.size,
        "Cache-Control": "no-store",
      });
      fs.createReadStream(fullPath).on("error", () => res.destroy()).pipe(res);
      return;
    }

    // ==================== ADMIN API ====================
    if (pathname === "/admin/status" && req.method === "GET") {
      const chromeAlive = await this.engine.isChromeAlive();
      const chromeBin = findChromeBinary(this.engine.chromeBin);
      const runningTasks = this.store
        .listTasks(30)
        .filter((t) => t.status === "running")
        .map((t) => ({
          id: t.id,
          row_id: t.row_id || "",
          type: t.type,
          prompt: t.prompt,
          account_id: t.account_id,
          progress: t.progress || 10,
          progress_text: t.progress_text || "Đang xử lý trên Chrome...",
        }));
      return this._sendJson(res, 200, {
        ok: true,
        base_url: this.baseUrl,
        api_key: this.store.settings.apiKey,
        chrome_alive: chromeAlive,
        chrome_visibility_error: this.engine.lastChromeVisibilityError || null,
        chrome_installed: Boolean(chromeBin),
        chrome_bin: chromeBin,
        cdp_port: this.engine.cdpPort,
        active_tasks: this.engine.activeCount,
        running_tasks: runningTasks,
        max_concurrency: this.store.settings.maxConcurrency || 3,
        keepalive_running: this.engine.keepaliveRunning,
        keepalive_interval_minutes: this.store.settings.keepaliveIntervalMinutes || 360,
        settings: this.store.settings,
        stats: this.store.stats(),
      });
    }

    if ((pathname === "/admin/chrome/show" || pathname === "/admin/chrome/hide") && req.method === "POST") {
      try {
        const visible = pathname === "/admin/chrome/show";
        this.store.saveSettings({ showChromeWindow: visible });
        if (!(await this.engine.isChromeAlive())) {
          return this._sendJson(res, 200, { ok: true, exists: false, changed: false, visible });
        }
        if (visible) await this.engine.bringChromeToFront({ saveSetting: false });
        else await this.engine.hideChromeWindows({ saveSetting: false });
        return this._sendJson(res, 200, {
          ok: true, exists: true, changed: true, visible, cdp_port: this.engine.cdpPort,
        });
      } catch (err) {
        return this._sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    if (pathname === "/admin/chrome/close" && req.method === "POST") {
      try {
        const body = await this._readJson(req);
        let out = { ok: true, closed: false };
        if (typeof this.engine.closeAllChromeBrowsers === "function") {
          out = await this.engine.closeAllChromeBrowsers({ cancelPending: body.cancelPending === true, loginOnly: body.loginOnly === true });
        }
        return this._sendJson(res, 200, out);
      } catch (err) {
        return this._sendJson(res, 500, { ok: false, error: err.message });
      }
    }


    if (pathname === "/admin/accounts" && req.method === "GET") {
      return this._sendJson(res, 200, {
        accounts: this.store.listAccounts(),
      });
    }

    if (pathname === "/admin/accounts" && req.method === "POST") {
      const body = await this._readJson(req);
      try {
        const { account, isNew } = this.store.addAccount(
          body.name || "",
          typeof body.cookies === "object" && !Array.isArray(body.cookies)
            ? JSON.stringify(body.cookies) : body.cookies || body.cookie || "",
          body.email || ""
        );
        let checkResult = null;
        if (body.autoCheck && typeof this.engine.renewAccount === "function") {
          checkResult = await this.engine.renewAccount(account);
        }
        const latest =
          this.store.listAccounts().find((a) => a.id === account.id) || {
            id: account.id,
            name: account.name,
            cookie_count: account.cookies.length,
            status: account.status,
          };
        return this._sendJson(res, 200, {
          ok: true,
          is_new: isNew,
          check: checkResult,
          account: latest,
        });
      } catch (err) {
        return this._sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/admin/accounts/browser-login" && req.method === "POST") {
      const body = await this._readJson(req);
      try {
        const result = await this.engine.loginWithBrowser({
          accountName: body.name || "",
          accountId: body.accountId || "",
          forceNewProfile: Boolean(body.forceNewProfile),
          slotOffset: Number(body.slotOffset || 0),
          timeoutSec: Number(body.timeoutSec || 240),
        });
        return this._sendJson(res, 200, result);
      } catch (err) {
        return this._sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (
      (pathname === "/admin/accounts/renew-all" || pathname === "/admin/accounts/keepalive") &&
      req.method === "POST"
    ) {
      const result = await this.engine.renewAllAccounts();
      return this._sendJson(res, 200, result);
    }

    const accActionMatch = pathname.match(
      /^\/admin\/accounts\/([^/]+)\/(toggle|test|renew|quota|open-chrome)$/
    );
    if (accActionMatch) {
      const accId = accActionMatch[1];
      const action = accActionMatch[2];
      const acc = this.store.getAccount(accId);
      if (!acc) {
        return this._sendJson(res, 404, { ok: false, error: "Không tìm thấy ních" });
      }

      if (action === "toggle" && req.method === "POST") {
        const updated = this.store.toggleAccount(accId);
        return this._sendJson(res, 200, { ok: true, status: updated.status });
      }
      if ((action === "test" || action === "renew") && req.method === "POST") {
        const r = await this.engine.renewAccount(acc);
        return this._sendJson(res, 200, r);
      }
      if (action === "quota" && (req.method === "GET" || req.method === "POST")) {
        const r = await this.engine.checkAccountQuota(acc);
        return this._sendJson(res, 200, r);
      }
      if (action === "open-chrome" && req.method === "POST") {
        try {
          const r = await this.engine.loginWithBrowser({
            accountId: acc.id,
            accountName: acc.name || "",
            timeoutSec: 240,
          });
          return this._sendJson(res, 200, r);
        } catch (err) {
          return this._sendJson(res, 400, { ok: false, error: err.message });
        }
      }
    }

    const accDeleteMatch = pathname.match(/^\/admin\/accounts\/([^/]+)$/);
    if (accDeleteMatch && req.method === "DELETE") {
      const ok = this.store.deleteAccount(accDeleteMatch[1]);
      return this._sendJson(res, 200, { ok });
    }

    if (pathname === "/admin/tasks" && req.method === "GET") {
      const limit = Number(parsedUrl.searchParams.get("limit") || 100);
      return this._sendJson(res, 200, { tasks: this.store.listTasks(limit) });
    }

    if (pathname === "/admin/tasks" && req.method === "DELETE") {
      this.store.clearTasks();
      return this._sendJson(res, 200, { ok: true });
    }

    if (pathname === "/admin/media" && req.method === "GET") {
      const files = [];
      try {
        const names = fs.readdirSync(this.store.mediaDir);
        for (const name of names) {
          const ext = path.extname(name).toLowerCase();
          if (![".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm"].includes(ext)) continue;
          const st = fs.statSync(path.join(this.store.mediaDir, name));
          files.push({
            name,
            url: `/v1/media/${encodeURIComponent(name)}`,
            type: [".mp4", ".webm"].includes(ext) ? "video" : "image",
            size: st.size,
            created_at: Math.floor(st.mtimeMs / 1000),
          });
        }
        files.sort((a, b) => b.created_at - a.created_at);
      } catch (_err) {
        // ignore
      }
      return this._sendJson(res, 200, { media: files });
    }

    const mediaDeleteMatch = pathname.match(/^\/admin\/media\/([^/]+)$/);
    if (mediaDeleteMatch && req.method === "DELETE") {
      const name = path.basename(decodeURIComponent(mediaDeleteMatch[1]));
      const p = path.join(this.store.mediaDir, name);
      if (fs.existsSync(p)) {
        fs.unlinkSync(p);
        return this._sendJson(res, 200, { ok: true });
      }
      return this._sendJson(res, 404, { ok: false, error: "File not found" });
    }

    if (pathname === "/admin/batch-rows" && req.method === "GET") {
      return this._sendJson(res, 200, { rows: this.store.getBatchRows() });
    }

    if (pathname === "/admin/batch-rows" && req.method === "POST") {
      const body = await this._readJson(req);
      const saved = this.store.saveBatchRows(body.rows || []);
      return this._sendJson(res, 200, { ok: true, count: saved.length });
    }

    if (pathname === "/admin/settings" && req.method === "GET") {
      return this._sendJson(res, 200, { settings: this.store.settings });
    }

    if (pathname === "/admin/settings" && req.method === "POST") {
      const body = await this._readJson(req);
      const updated = this.store.saveSettings(body);
      this.engine.startKeepaliveLoop();
      return this._sendJson(res, 200, { ok: true, settings: updated });
    }

    if (pathname === "/admin/apikey/rotate" && req.method === "POST") {
      const newKey = this.store.rotateApiKey();
      return this._sendJson(res, 200, { ok: true, api_key: newKey });
    }

    if (pathname === "/admin/logs" && req.method === "GET") {
      return this._sendJson(res, 200, { logs: this.engine.getLogs(120) });
    }

    if (pathname === "/admin/ai/test-gemini" && req.method === "POST") {
      const body = await this._readJson(req);
      const apiKey = String(body.apiKey || this.store.settings.geminiApiKey || "").trim();
      const model = String(body.model || this.store.settings.geminiModel || "gemini-2.5-flash").trim();
      if (!apiKey) {
        return this._sendJson(res, 400, { ok: false, error: "Vui lòng nhập Gemini API Key" });
      }
      try {
        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: "Trả lời ngắn gọn: OK" }] }],
            }),
            signal: AbortSignal.timeout(15000),
          }
        );
        const data = await geminiRes.json().catch(() => ({}));
        if (!geminiRes.ok) {
          throw new Error(data.error?.message || `Gemini HTTP ${geminiRes.status}`);
        }
        this.store.saveSettings({ geminiApiKey: apiKey, geminiModel: model });
        return this._sendJson(res, 200, {
          ok: true,
          model,
          reply: data.candidates?.[0]?.content?.parts?.[0]?.text || "OK",
        });
      } catch (err) {
        return this._sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/admin/ai/generate-script" && req.method === "POST") {
      const body = await this._readJson(req);
      const provider = String(body.provider || "muse-spark").toLowerCase();
      const topic = String(body.topic || "").trim();
      const count = Math.max(1, Math.min(30, Number(body.count || 5)));
      const duration = String(body.duration || "20s");
      const durSec = Math.max(5, parseInt(duration.replace(/[^\d]/g, ""), 10) || 20);
      const quality = String(body.quality || "4K");
      const aspectRatio = String(body.aspectRatio || "9:16");
      const targetMode = String(body.mode || body.targetMode || "both");
      const characterImage = body.characterImage || null;
      const productImages = Array.isArray(body.productImages)
        ? body.productImages.filter((p) => p && p.b64)
        : body.productImage && body.productImage.b64
        ? [body.productImage]
        : [];

      if (!topic) {
        return this._sendJson(res, 400, { ok: false, error: "Vui lòng nhập chủ đề kịch bản" });
      }

      const longVideoNote =
        (targetMode === "video" || targetMode === "both") && durSec > 10
          ? `\n- Vì mỗi video có độ dài ${durSec} giây (>10s), trong mỗi dòng Prompt Video hãy mô tả chuỗi chuyển động nối tiếp qua ${Math.ceil(durSec / 10)} phân cảnh nhỏ liên mạch và kèm yêu cầu ghép nối các đoạn thành 1 video hoàn chỉnh dài ${durSec} giây.`
          : "";

      const charNote =
        characterImage && characterImage.b64
          ? "\nLưu ý về Nhân vật mẫu: Người dùng có đính kèm Ảnh tham chiếu Nhân vật. Hãy quan sát kỹ khuôn mặt, kiểu tóc, trang phục, vóc dáng và thần thái của nhân vật trong ảnh để mô tả đồng nhất xuyên suốt tất cả các phân cảnh."
          : "";
      const prodNote =
        productImages.length > 0
          ? `\nLưu ý về Sản phẩm mẫu (${productImages.length} sản phẩm): Người dùng có đính kèm ${productImages.length} Ảnh tham chiếu Sản phẩm. Hãy quan sát kỹ đặc điểm sản phẩm trong ảnh (màu sắc, kiểu dáng, bao bì, chất liệu) và mô tả đồng nhất sản phẩm trong từng phân cảnh.`
          : "";

      const modeInstruction =
        targetMode === "both"
          ? `Hãy viết bộ kịch bản gồm 2 phần theo đúng thứ tự Luồng (Tạo Ảnh trước ➔ Tạo Video sau):
- Phần 1: Viết chính xác ${count} dòng bắt đầu bằng tiền tố "[IMAGE] " để tạo Ảnh AI sắc nét (${quality}) làm khung hình chuẩn.
- Phần 2: Viết chính xác ${count} dòng bắt đầu bằng tiền tố "[VIDEO] " để tạo Video AI chuyển động mượt mà (tỉ lệ ${aspectRatio}, thời lượng ${duration}, chất lượng ${quality}) tương ứng với ${count} ảnh ở Phần 1.`
          : `Hãy viết chính xác ${count} câu lệnh Prompt chi tiết để tạo ${
              targetMode === "video"
                ? `Video AI (tỉ lệ ${aspectRatio}, thời lượng ${duration}, chất lượng ${quality})`
                : `Ảnh AI (tỉ lệ ${aspectRatio}, chất lượng ${quality})`
            } về chủ đề: "${topic}".`;

      const systemPrompt = `Bạn là đạo diễn hình ảnh & biên kịch AI chuyên nghiệp của Muse Studio.
Chủ đề kịch bản: "${topic}".${charNote}${prodNote}
${modeInstruction}
Yêu cầu bắt buộc:
- Mỗi dòng là 1 Prompt hoàn chỉnh (mô tả bối cảnh, nhân vật/sản phẩm, góc máy, ánh sáng điện ảnh ${quality}).${longVideoNote}
- KHÔNG đánh số thứ tự đầu dòng, KHÔNG dùng dấu gạch đầu dòng, KHÔNG viết lời mở đầu hay kết thúc.`;

      const parseGeneratedLines = (rawText) => {
        const cleaned = String(rawText || "")
          .split("\n")
          .map((l) => l.replace(/^(\d+[\.\)\-]|[-*•])\s*/, "").trim())
          .filter((l) => l.length > 8);

        if (targetMode === "both") {
          const imagePrompts = [];
          const videoPrompts = [];
          const otherLines = [];
          for (const line of cleaned) {
            if (/^\[(IMAGE|ANH|ẢNH)\]/i.test(line)) {
              imagePrompts.push(line.replace(/^\[(IMAGE|ANH|ẢNH)\]\s*:?\s*/i, "").trim());
            } else if (/^\[(VIDEO|VID)\]/i.test(line)) {
              videoPrompts.push(line.replace(/^\[(VIDEO|VID)\]\s*:?\s*/i, "").trim());
            } else {
              otherLines.push(line);
            }
          }
          if (!imagePrompts.length && !videoPrompts.length && otherLines.length) {
            const half = Math.ceil(otherLines.length / 2);
            imagePrompts.push(...otherLines.slice(0, half));
            videoPrompts.push(...otherLines.slice(half));
          }
          const combined = [
            ...imagePrompts.slice(0, count).map((p) => `[IMAGE] ${p}`),
            ...videoPrompts.slice(0, count).map((p) => `[VIDEO] ${p}`),
          ];
          return {
            imagePrompts: imagePrompts.slice(0, count),
            videoPrompts: videoPrompts.slice(0, count),
            prompts: combined,
            text: combined.join("\n"),
          };
        }

        const lines = cleaned
          .map((l) => l.replace(/^\[(IMAGE|ANH|ẢNH|VIDEO|VID)\]\s*:?\s*/i, "").trim())
          .slice(0, count);
        return {
          imagePrompts: targetMode === "image" ? lines : [],
          videoPrompts: targetMode === "video" ? lines : [],
          prompts: lines,
          text: lines.join("\n"),
        };
      };

      if (provider === "gemini") {
        const rawKey = body.apiKey || body.geminiApiKey || this.store.settings.geminiApiKey || "";
        const apiKey = String(rawKey).trim();
        const rawModel =
          body.model || body.geminiModel || this.store.settings.geminiModel || "gemini-2.5-flash";
        const model = String(rawModel).trim();
        if (!apiKey) {
          return this._sendJson(res, 400, {
            ok: false,
            error: "Chưa nhập Gemini API Key! Vui lòng dán Gemini API Key ở ô cấu hình bên trên.",
          });
        }
        if (body.apiKey || body.geminiApiKey) {
          this.store.saveSettings({ geminiApiKey: apiKey, geminiModel: model });
        }

        try {
          const parts = [{ text: systemPrompt }];
          if (characterImage && characterImage.b64) {
            parts.push({
              inlineData: {
                mimeType: characterImage.mime || "image/png",
                data: characterImage.b64,
              },
            });
          }
          for (const pImg of productImages.slice(0, 6)) {
            parts.push({
              inlineData: {
                mimeType: pImg.mime || "image/png",
                data: pImg.b64,
              },
            });
          }

          const geminiRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ parts }],
                generationConfig: { temperature: 0.7 },
              }),
              signal: AbortSignal.timeout(45000),
            }
          );
          const data = await geminiRes.json().catch(() => ({}));
          if (!geminiRes.ok) {
            throw new Error(data.error?.message || `Gemini API lỗi HTTP ${geminiRes.status}`);
          }
          const rawText =
            (data.candidates?.[0]?.content?.parts || [])
              .map((p) => p.text || "")
              .join("\n")
              .trim() || "";
          const parsed = parseGeneratedLines(rawText);
          return this._sendJson(res, 200, {
            ok: true,
            provider: "gemini",
            model,
            ...parsed,
          });
        } catch (err) {
          return this._sendJson(res, 500, { ok: false, error: `Lỗi Gemini API: ${err.message}` });
        }
      }

      // Fallback / Muse-Spark provider
      try {
        const out = await this.engine.chatCompletion({
          prompt: systemPrompt,
          model: "muse-spark",
        });
        const parsed = parseGeneratedLines(out.text || "");
        return this._sendJson(res, 200, {
          ok: true,
          provider: "muse-spark",
          ...parsed,
        });
      } catch (err) {
        return this._sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    if (pathname === "/admin/generate" && req.method === "POST") {
      const body = await this._readJson(req);
      const mode = String(body.mode || "video").toLowerCase();
      const prompt = String(body.prompt || "").trim();
      if (!prompt) {
        return this._sendJson(res, 400, { ok: false, error: "Prompt không được để trống" });
      }

      const refList = [];
      if (body.characterImage && body.characterImage.b64) {
        refList.push({ ...body.characterImage, role: "character" });
      }
      if (body.productImage && body.productImage.b64) {
        refList.push({ ...body.productImage, role: "product" });
      }
      if (Array.isArray(body.referenceImages)) {
        for (const r of body.referenceImages) {
          if (r && r.b64) refList.push(r);
        }
      } else if (body.referenceImage && body.referenceImage.b64) {
        refList.push(body.referenceImage);
      } else if (body.linkedImageFilename) {
        try {
          const safeName = path.basename(String(body.linkedImageFilename));
          const fullPath = path.join(this.store.mediaDir, safeName);
          if (fs.existsSync(fullPath)) {
            const buf = fs.readFileSync(fullPath);
            const ext = path.extname(safeName).toLowerCase();
            const mime =
              ext === ".jpg" || ext === ".jpeg"
                ? "image/jpeg"
                : ext === ".webp"
                ? "image/webp"
                : "image/png";
            refList.push({
              b64: buf.toString("base64"),
              mime,
              name: safeName,
              role: "reference",
            });
          }
        } catch (_err) {
          // ignore if file read fails
        }
      }

      const runGenerationPayload = async () => {
        if (mode === "image") {
          const out = await this.engine.generateImage({
            prompt,
            model: body.model || "muse-image",
            aspectRatio: body.aspectRatio || "1:1",
            quality: body.quality || "4K",
            referenceImages: refList,
            accountId: body.accountId || "",
            rowId: body.rowId || "",
          });
          return {
            ok: true,
            mode: "image",
            taskId: out.taskId,
            accountName: out.accountName,
            productTitle: out.productTitle || "",
            mediaUrl: out.images[0]?.url || "",
            filename: out.images[0]?.filename || "",
            images: out.images.map((i) => ({ url: i.url, filename: i.filename })),
          };
        }

        if (mode === "chat") {
          const out = await this.engine.chatCompletion({
            prompt,
            model: body.model || "muse-spark",
          });
          return {
            ok: true,
            mode: "chat",
            taskId: out.taskId,
            text: out.text,
          };
        }

        const out = await this.engine.generateVideo({
          prompt,
          model: body.model || "muse-video",
          aspectRatio: body.aspectRatio || "9:16",
          duration: body.duration || "20s",
          quality: body.quality || "4K",
          referenceImages: refList,
          accountId: body.accountId || "",
          rowId: body.rowId || "",
        });
        return {
          ok: true,
          mode: "video",
          taskId: out.taskId,
          accountName: out.accountName,
          productTitle: out.productTitle || "",
          mediaUrl: out.video?.url || "",
          filename: out.video?.filename || "",
          video: { url: out.video?.url, filename: out.video?.filename },
        };
      };

      if (body.async) {
        const jobId = `job_${crypto.randomBytes(6).toString("hex")}`;
        const jobRecord = {
          jobId,
          rowId: body.rowId || "",
          status: "running",
          createdAt: Date.now(),
          result: null,
          error: null,
        };
        this.asyncJobs.set(jobId, jobRecord);

        runGenerationPayload()
          .then((resultData) => {
            jobRecord.status = "done";
            jobRecord.result = resultData;
          })
          .catch((err) => {
            jobRecord.status = "error";
            jobRecord.error = err.message || "Lỗi tạo video";
          })
          .finally(() => {
            setTimeout(() => {
              this.asyncJobs.delete(jobId);
            }, 2 * 60 * 60 * 1000);
          });

        return this._sendJson(res, 200, {
          ok: true,
          async: true,
          jobId,
        });
      }

      try {
        const payload = await runGenerationPayload();
        return this._sendJson(res, 200, payload);
      } catch (err) {
        return this._sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    const genJobMatch = pathname.match(/^\/admin\/generate\/job\/([^/]+)$/);
    if (genJobMatch && req.method === "GET") {
      const job = this.asyncJobs.get(genJobMatch[1]);
      if (!job) {
        return this._sendJson(res, 404, { ok: false, error: "Job not found" });
      }
      let progress = job.status === "done" ? 100 : 0;
      let progressText = "";
      if (job.status === "running" && job.rowId) {
        const activeTask = (this.store.listActiveTasks() || []).find(
          (t) => t.row_id === job.rowId
        );
        if (activeTask) {
          progress = Number(activeTask.progress || 0);
          progressText = String(activeTask.progress_text || "");
        }
      }
      return this._sendJson(res, 200, {
        ok: true,
        jobId: job.jobId,
        status: job.status,
        progress,
        progress_text: progressText,
        result: job.result,
        error: job.error,
      });
    }

    if (pathname === "/admin/extension.zip" && req.method === "GET") {
      const extDir = path.join(this.rootDir, "extension");
      const files = [];
      if (fs.existsSync(extDir)) {
        for (const f of fs.readdirSync(extDir)) {
          const fp = path.join(extDir, f);
          if (!fs.statSync(fp).isFile()) continue;
          let content = fs.readFileSync(fp);
          if (f === "popup.js") {
            let txt = content.toString("utf-8");
            txt = txt.replace(/http:\/\/localhost:8638/g, this.baseUrl);
            content = Buffer.from(txt, "utf-8");
          }
          files.push({ name: `muse-cookie-grabber/${f}`, data: content });
        }
      }
      const zipBuf = buildZipBuffer(files);
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="muse-studio-cookie-extension.zip"',
        "Content-Length": zipBuf.length,
      });
      res.end(zipBuf);
      return;
    }

    if (pathname === "/admin/tampermonkey.user.js" && req.method === "GET") {
      return this._sendJson(res, 410, { error: "Legacy cookie userscript disabled. Use the local-only browser extension instead." });
    }

    // ==================== OPENAI V1 API ====================
    if (pathname.startsWith("/v1/")) {
      if (!adminSession && !this._checkApiKey(req)) {
        return this._sendJson(res, 401, {
          error: { message: "Invalid API Key", type: "authentication_error" },
        });
      }
    }

    if (pathname === "/v1/models" && req.method === "GET") {
      const now = Math.floor(Date.now() / 1000);
      const modelIds = [
        "muse-spark",
        "muse-image",
        "muse-video",
        "muse-code",
        "gpt-4o",
        "gpt-4o-mini",
        "claude-sonnet-4-20250514",
        "dall-e-3",
        "gpt-image-1",
        "sora",
        "veo-3",
      ];
      return this._sendJson(res, 200, {
        object: "list",
        data: modelIds.map((id) => ({
          id,
          object: "model",
          created: now,
          owned_by: "muse-studio",
        })),
      });
    }

    if (pathname === "/v1/chat/completions" && req.method === "POST") {
      const body = await this._readJson(req);
      const model = body.model || "muse-spark";
      const stream = Boolean(body.stream);
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const prompt = messages
        .map((m) => {
          if (typeof m.content === "string") return m.content;
          if (Array.isArray(m.content)) {
            return m.content
              .map((part) => (typeof part === "string" ? part : part.text || ""))
              .join("\n");
          }
          return "";
        })
        .filter(Boolean)
        .join("\n\n");

      const resolved = resolveModel(model);
      const chatId = "chatcmpl-" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
      const created = Math.floor(Date.now() / 1000);

      try {
        if (resolved.type === "image") {
          const imgOut = await this.engine.generateImage({ prompt, model });
          const md = imgOut.images
            .map((img) => `![Generated Image](${this._mediaUrl(img.url)})`)
            .join("\n\n");
          return this._sendChatResponse(res, { chatId, created, model, text: md, stream });
        }

        if (resolved.type === "video") {
          const vidOut = await this.engine.generateVideo({ prompt, model });
          const fullUrl = this._mediaUrl(vidOut.video.url);
          const md = `[🎬 Tải Video (${vidOut.video.filename})](${fullUrl})\n\n<video controls src="${fullUrl}" width="480"></video>`;
          return this._sendChatResponse(res, { chatId, created, model, text: md, stream });
        }

        if (stream) {
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
          });

          const roleChunk = {
            id: chatId,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }],
          };
          res.write(`data: ${JSON.stringify(roleChunk)}\n\n`);

          await this.engine.chatCompletion({
            prompt,
            model,
            onDelta: (delta) => {
              const chunk = {
                id: chatId,
                object: "chat.completion.chunk",
                created,
                model,
                choices: [{ index: 0, delta: { content: delta }, finish_reason: null }],
              };
              res.write(`data: ${JSON.stringify(chunk)}\n\n`);
            },
          });

          const stopChunk = {
            id: chatId,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          };
          res.write(`data: ${JSON.stringify(stopChunk)}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }

        const out = await this.engine.chatCompletion({ prompt, model });
        return this._sendChatResponse(res, {
          chatId,
          created,
          model,
          text: out.text,
          stream: false,
        });
      } catch (err) {
        return this._sendJson(res, 500, {
          error: { message: err.message, type: "api_error" },
        });
      }
    }

    if (pathname === "/v1/responses" && req.method === "POST") {
      const body = await this._readJson(req);
      const model = body.model || "muse-spark";
      let prompt = "";
      if (typeof body.input === "string") {
        prompt = body.input;
      } else if (Array.isArray(body.input)) {
        prompt = body.input
          .map((item) => {
            if (typeof item === "string") return item;
            if (typeof item.content === "string") return item.content;
            if (Array.isArray(item.content)) {
              return item.content.map((c) => c.text || "").join("\n");
            }
            return "";
          })
          .filter(Boolean)
          .join("\n\n");
      }

      try {
        const out = await this.engine.chatCompletion({ prompt, model });
        const respId = "resp_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
        return this._sendJson(res, 200, {
          id: respId,
          object: "response",
          created_at: Math.floor(Date.now() / 1000),
          status: "completed",
          model,
          output: [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: out.text }],
            },
          ],
          output_text: out.text,
        });
      } catch (err) {
        return this._sendJson(res, 500, {
          error: { message: err.message, type: "api_error" },
        });
      }
    }

    if (pathname === "/v1/images/generations" && req.method === "POST") {
      const body = await this._readJson(req);
      const prompt = body.prompt || "";
      const responseFormat = body.response_format || "url";
      try {
        const out = await this.engine.generateImage({
          prompt,
          model: body.model || "muse-image",
          aspectRatio: body.aspect_ratio || "",
        });
        return this._sendJson(res, 200, {
          created: Math.floor(Date.now() / 1000),
          data: out.images.map((img) =>
            responseFormat === "b64_json"
              ? { b64_json: img.b64, revised_prompt: prompt }
              : { url: this._mediaUrl(img.url), revised_prompt: prompt }
          ),
        });
      } catch (err) {
        return this._sendJson(res, 500, {
          error: { message: err.message, type: "api_error" },
        });
      }
    }

    if (pathname === "/v1/images/edits" && req.method === "POST") {
      const ct = String(req.headers["content-type"] || "");
      let prompt = "";
      let model = "muse-image";
      let responseFormat = "url";
      const referenceImages = [];

      if (ct.includes("multipart/form-data")) {
        const boundaryMatch = ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
        const boundary = boundaryMatch ? boundaryMatch[1] || boundaryMatch[2] : "";
        const buf = await this._readBodyBuffer(req);
        const { fields, files } = parseMultipart(buf, boundary);
        prompt = fields.prompt || "";
        model = fields.model || "muse-image";
        responseFormat = fields.response_format || "url";
        for (const f of files) {
          referenceImages.push({ b64: f.b64, mime: f.mime, name: f.filename });
        }
      } else {
        const body = await this._readJson(req);
        prompt = body.prompt || "";
        model = body.model || "muse-image";
        responseFormat = body.response_format || "url";
        if (Array.isArray(body.images)) {
          for (const item of body.images) {
            if (typeof item === "string") {
              const b64 = item.includes(",") ? item.split(",")[1] : item;
              referenceImages.push({ b64, mime: "image/png", name: "ref.png" });
            } else if (item && item.b64) {
              referenceImages.push(item);
            }
          }
        }
      }

      try {
        const out = await this.engine.generateImage({
          prompt,
          model,
          referenceImages,
        });
        return this._sendJson(res, 200, {
          created: Math.floor(Date.now() / 1000),
          data: out.images.map((img) =>
            responseFormat === "b64_json"
              ? { b64_json: img.b64, revised_prompt: prompt }
              : { url: this._mediaUrl(img.url), revised_prompt: prompt }
          ),
        });
      } catch (err) {
        return this._sendJson(res, 500, {
          error: { message: err.message, type: "api_error" },
        });
      }
    }

    if (pathname === "/v1/images/tasks" && req.method === "POST") {
      const body = await this._readJson(req);
      const prompt = body.prompt || "";
      const model = body.model || "muse-image";
      const placeholder = this.store.createTask("image_async", prompt, model);

      this.engine
        .generateImage({
          prompt,
          model,
          aspectRatio: body.aspect_ratio || "",
        })
        .then((out) => {
          this.store.finishTask(placeholder.id, {
            data: out.images.map((i) => ({ url: i.url })),
          });
        })
        .catch((err) => {
          this.store.finishTask(placeholder.id, null, err.message);
        });

      return this._sendJson(res, 200, {
        id: placeholder.id,
        status: "running",
        created_at: placeholder.created_at,
      });
    }

    const imgTaskMatch = pathname.match(/^\/v1\/images\/tasks\/([^/]+)$/);
    if (imgTaskMatch && req.method === "GET") {
      const t = this.store.getTask(imgTaskMatch[1]);
      if (!t) return this._sendJson(res, 404, { error: "Task not found" });
      const task = { ...t };
      if (t.result?.data) {
        task.result = { ...t.result, data: t.result.data.map(image => ({ ...image, url: this._mediaUrl(image.url) })) };
      }
      return this._sendJson(res, 200, task);
    }

    if (pathname === "/v1/videos" && req.method === "POST") {
      const ct = String(req.headers["content-type"] || "");
      let prompt = "";
      let model = "muse-video";
      let aspectRatio = "9:16";
      let duration = "5s";
      let referenceImage = null;
      let asyncMode = false;

      if (ct.includes("multipart/form-data")) {
        const boundaryMatch = ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
        const boundary = boundaryMatch ? boundaryMatch[1] || boundaryMatch[2] : "";
        const buf = await this._readBodyBuffer(req);
        const { fields, files } = parseMultipart(buf, boundary);
        prompt = fields.prompt || "";
        model = fields.model || "muse-video";
        aspectRatio = fields.aspect_ratio || fields.size || "9:16";
        duration = fields.duration || "5s";
        asyncMode = fields.async === "true";
        if (files.length > 0) {
          referenceImage = {
            b64: files[0].b64,
            mime: files[0].mime,
            name: files[0].filename,
          };
        }
      } else {
        const body = await this._readJson(req);
        prompt = body.prompt || "";
        model = body.model || "muse-video";
        aspectRatio = body.aspect_ratio || body.size || "9:16";
        duration = body.duration || "5s";
        asyncMode = Boolean(body.async);
        if (body.input_reference) {
          const b64 = String(body.input_reference).includes(",")
            ? String(body.input_reference).split(",")[1]
            : String(body.input_reference);
          referenceImage = { b64, mime: "image/png", name: "first_frame.png" };
        }
      }

      if (asyncMode) {
        const placeholder = this.store.createTask("video_async", prompt, model);
        this.engine
          .generateVideo({ prompt, model, aspectRatio, duration, referenceImage })
          .then((out) => {
            this.store.finishTask(placeholder.id, {
              url: out.video.url,
              filename: out.video.filename,
            });
          })
          .catch((err) => {
            this.store.finishTask(placeholder.id, null, err.message);
          });

        return this._sendJson(res, 200, {
          id: placeholder.id,
          object: "video",
          status: "in_progress",
          created_at: placeholder.created_at,
        });
      }

      try {
        const out = await this.engine.generateVideo({
          prompt,
          model,
          aspectRatio,
          duration,
          referenceImage,
        });
        return this._sendJson(res, 200, {
          id: out.taskId,
          object: "video",
          status: "completed",
          created_at: Math.floor(Date.now() / 1000),
          url: this._mediaUrl(out.video.url),
          data: [{ url: this._mediaUrl(out.video.url) }],
        });
      } catch (err) {
        return this._sendJson(res, 500, {
          error: { message: err.message, type: "api_error" },
        });
      }
    }

    const vidTaskMatch = pathname.match(/^\/v1\/videos\/([^/]+)$/);
    if (vidTaskMatch && req.method === "GET") {
      const t = this.store.getTask(vidTaskMatch[1]);
      if (!t) return this._sendJson(res, 404, { error: "Video task not found" });
      return this._sendJson(res, 200, {
        id: t.id,
        object: "video",
        status:
          t.status === "succeeded"
            ? "completed"
            : t.status === "failed"
            ? "failed"
            : "in_progress",
        url: t.result?.url ? this._mediaUrl(t.result.url) : (t.result?.video?.url ? this._mediaUrl(t.result.video.url) : null),
        error: t.error || null,
      });
    }

    return this._sendJson(res, 404, { error: `Not found: ${pathname}` });
  }

  _sendChatResponse(res, { chatId, created, model, text, stream }) {
    if (stream) {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      const chunk1 = {
        id: chatId,
        object: "chat.completion.chunk",
        created,
        model,
        choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }],
      };
      const chunk2 = {
        id: chatId,
        object: "chat.completion.chunk",
        created,
        model,
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      };
      res.write(`data: ${JSON.stringify(chunk1)}\n\n`);
      res.write(`data: ${JSON.stringify(chunk2)}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    this._sendJson(res, 200, {
      id: chatId,
      object: "chat.completion",
      created,
      model,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: text },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 20, completion_tokens: 80, total_tokens: 100 },
    });
  }
}

module.exports = {
  MuseServer,
  buildZipBuffer,
};

