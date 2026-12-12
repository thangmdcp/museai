const fs = require('node:fs');
const path = require('node:path');
const { verify } = require('node:crypto');
const { machineId } = require('./machine-id.cjs');
const DAY = 86400000;
function verifyLease(token, publicKey, machine, now) {
  if (typeof token !== 'string' || token.length > 10000) throw new Error('Phien ban quyen khong hop le.');
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'MSL1' || !parts.slice(1).every(part => /^[A-Za-z0-9_-]+$/.test(part)) || !verify('sha256', Buffer.from(parts[1]), publicKey, Buffer.from(parts[2], 'base64url'))) throw new Error('Chu ky ban quyen khong hop le.');
  const grant = JSON.parse(Buffer.from(parts[1], 'base64url'));
  if (grant.product !== 'MuseStudio' || grant.machine !== machine || typeof grant.id !== 'string' || !Number.isSafeInteger(grant.issuedAt) || !Number.isSafeInteger(grant.expiresAt) || grant.expiresAt <= grant.issuedAt || grant.expiresAt - grant.issuedAt > DAY || grant.issuedAt > now + 300000 || grant.expiresAt <= now || (grant.licenseExpiresAt !== null && (!Number.isSafeInteger(grant.licenseExpiresAt) || grant.expiresAt > grant.licenseExpiresAt))) throw new Error('Phien ban quyen het han hoac khong thuoc may nay.');
  return grant;
}
function createOnlineLicense({ root, endpoint, publicKey, safeStorage, machine = machineId(), now = Date.now, request = fetch }) {
  const origin = new URL(endpoint);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('License endpoint phai la HTTPS origin.');
  const file = path.join(root, 'online-license.dat');
  let state = { key: '', token: '', lastSeen: 0 }; let loadError = false; let lastWrite = 0; let pending = null;
  try {
    if (fs.existsSync(file)) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error();
      state = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
      if (typeof state.key !== 'string' || typeof state.token !== 'string' || !Number.isFinite(state.lastSeen)) throw new Error();
    }
  } catch { loadError = true; }
  function persist() {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows chua san sang ma hoa ban quyen.');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(file + '.tmp', safeStorage.encryptString(JSON.stringify(state)));
    fs.renameSync(file + '.tmp', file); lastWrite = now();
  }
  function check() {
    try {
      if (loadError) throw new Error('Du lieu ban quyen bi hong. Hay kich hoat lai qua Internet.');
      if (state.lastSeen - now() > 300000) throw new Error('Dong ho bi lui. Hay dong bo ngay gio Windows.');
      if (!state.token) throw new Error('Can kich hoat hoac xac thuc lai ban quyen qua Internet.');
      const grant = verifyLease(state.token, publicKey, machine, Math.max(now(), state.lastSeen));
      state.lastSeen = Math.max(state.lastSeen, now());
      if (now() - lastWrite >= 60000) persist();
      return { valid: true, machine, expiresAt: grant.licenseExpiresAt === null ? null : new Date(grant.licenseExpiresAt).toISOString(), offlineUntil: new Date(grant.expiresAt).toISOString(), message: 'Ban quyen: ' + (grant.licenseExpiresAt === null ? 'Vinh vien' : new Date(grant.licenseExpiresAt).toLocaleString('vi-VN')) + '. Phien offline den ' + new Date(grant.expiresAt).toLocaleString('vi-VN') };
    } catch (error) { return { valid: false, machine, message: error.message }; }
  }
  async function exchange(key, activate) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(key || '')) return { valid: false, machine, message: 'Key kich hoat phai co 43 ky tu.' };
    try {
      const response = await request(new URL('/v1/license/' + (activate ? 'activate' : 'validate'), origin), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, machine }) });
      if (!response.ok) {
        if ([401, 403].includes(response.status) && key === state.key) { state.token = ''; persist(); }
        if (response.status >= 500 || response.status === 429) throw new Error('Server tam thoi khong san sang.');
        return { valid: false, machine, message: 'Key bi tu choi: het han, bi khoa hoac da gan may khac.' };
      }
      const result = await response.json();
      verifyLease(result.token, publicKey, machine, now());
      state = { key, token: result.token, lastSeen: now() }; persist(); loadError = false;
      return check();
    } catch {
      const cached = check();
      return !activate && cached.valid ? { ...cached, offline: true } : { valid: false, machine, message: 'Khong xac thuc duoc server. Kiem tra mang, dong ho va cau hinh license.' };
    }
  }
  function run(key, activate) {
    if (pending) return Promise.resolve({ valid: false, machine, message: 'Dang kiem tra ban quyen. Vui long doi.' });
    pending = exchange(key, activate).finally(() => { pending = null; }); return pending;
  }
  return { check, refresh: () => state.key ? run(state.key, false) : Promise.resolve(check()), activate: key => run(typeof key === 'string' ? key.trim() : '', true), assert() { const status = check(); if (!status.valid) throw new Error(status.message); } };
}
module.exports = { createOnlineLicense, verifyLease };

