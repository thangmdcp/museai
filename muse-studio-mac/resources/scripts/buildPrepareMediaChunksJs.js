
(async () => {
  try {
    const u = __SOURCE_JSON__;
    const key = __KEY_JSON__;
    if (!u) return { ok: false, err: 'no-media-src' };
    window.__embongMediaStore = window.__embongMediaStore || {};
    if (u.startsWith('data:')) {
      const idx = u.indexOf(',');
      const meta = u.slice(0, idx);
      const b64 = u.slice(idx + 1);
      const mime = (meta.split(';')[0] || 'data:image/png').replace('data:', '');
      window.__embongMediaStore[key] = b64;
      return { ok: true, mime, size: Math.floor(b64.length * 0.75), b64Len: b64.length, url: u };
    }
    const r = await fetch(u);
    if (!r.ok) return { ok: false, err: 'media-http-' + r.status };
    const b = await r.blob();
    const ab = await b.arrayBuffer();
    const bytes = new Uint8Array(ab);
    let s = '';
    for (let i = 0; i < bytes.length; i += 65536) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 65536));
    }
    const b64 = btoa(s);
    window.__embongMediaStore[key] = b64;
    return { ok: true, mime: b.type || '', size: b.size, b64Len: b64.length, url: u };
  } catch (e) {
    return { ok: false, err: String(e) };
  }
})()
