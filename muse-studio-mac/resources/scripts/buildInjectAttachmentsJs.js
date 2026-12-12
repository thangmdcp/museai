
(() => {
  try {
    const rawItems = __ITEMS_JSON__;
    const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
    if (!inputs.length) return { ok: false, err: 'no-file-input' };
    const ov = document.querySelector('[data-testid="hatch-composer-placeholder-overlay"]');
    const composer = ov ? ov.closest('form') : null;
    let input = null;
    if (composer) {
      input = inputs.find(x => composer.contains(x)) || null;
    }
    if (!input) {
      input = inputs.find(x => !x.closest('[class*="chat-user-bubble"], [class*="group/msg"]')) || inputs[0];
    }
    if (!input.getAttribute('accept')) input.setAttribute('accept', 'image/*');
    input.multiple = true;

    const dt = new DataTransfer();
    rawItems.forEach((item, idx) => {
      const byteChars = atob(item.b64);
      const bytes = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) bytes[i] = byteChars.charCodeAt(i);
      const mime = item.mime || 'image/png';
      const blob = new Blob([bytes], { type: mime });
      let ext = (mime.split('/')[1] || 'png').toLowerCase();
      if (ext === 'jpeg') ext = 'jpg';
      const fileName = item.name || ('reference_' + (idx + 1) + '.' + ext);
      const file = new File([blob], fileName, { type: mime });
      dt.items.add(file);
    });

    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return { ok: true, count: rawItems.length };
  } catch (e) {
    return { ok: false, err: String(e) };
  }
})()
