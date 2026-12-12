(() => {
  const list = [], seen = new Set();
  const imageFile = /\.(png|jpe?g|webp)(?:$|[?#])/i;
  const mediaFile = /\.(mp4|webm|mov)(?:$|[?#])/i;
  const excluded = el => Boolean(el.closest('form, [class*="chat-user-bubble"], [data-hatch-avatar-interaction], [data-hatch-media-owner="avatar-layer"], [aria-label="Muse"], [class*="avatar"]'));
  function add(el, tid) {
    if (excluded(el)) return;
    const video = el.matches('video') ? el : el.querySelector('video');
    const image = el.matches('img') ? el : el.querySelector('img');
    let isVideo = Boolean(video) || /video/.test(tid);
    // A video's poster is never a video source.
    let src = video ? (video.currentSrc || video.getAttribute('src') || video.querySelector('source')?.src || '') : '';
    // The rendered image uses Muse's public CDN/proxy. React's original may
    // point at an internal or expired VM hostname that cannot be downloaded.
    if (!isVideo && image) src = image.currentSrc || image.src || '';
    let byteLen = 0, sourceOptions = [];
    if (!src) {
      try {
        const key = Object.keys(el).find(k => k.startsWith('__reactFiber') || k.startsWith('__reactInternalInstance'));
        let fiber = key ? el[key] : null;
        for (let i = 0; fiber && i < 20; i++, fiber = fiber.return) {
          const data = fiber.memoizedProps?.presentation?.data;
          if (!data) continue;
          const item = data.videos?.[0] || (!isVideo ? data.images?.[0] : null);
          if (item) {
            isVideo = Boolean(data.videos?.length);
            sourceOptions = Object.values(item.variants || {}).map(v => typeof v === 'string' ? v : v?.url || v?.path).filter(v => typeof v === 'string' && /^https:\/\//.test(v)).slice(0, 5);
            const original = item.variants?.original;
            src = (typeof original === 'string' ? original : original?.url) || item.path || '';
            byteLen = item.byteLen || 0;
          }
          break;
        }
      } catch (_) {}
    }
    if (!src && !isVideo && image) src = image.currentSrc || image.src || '';
    if (el.matches('a[href]')) {
      const href = el.href;
      if (mediaFile.test(href) || mediaFile.test(el.getAttribute('download') || '')) {
        src = href;
        isVideo = true;
      } else if (imageFile.test(href) || imageFile.test(el.getAttribute('download') || '')) {
        src = href; isVideo = false;
      }
    }
    if (typeof src !== 'string' || !src || /avatar|emoji/i.test(src)) return;
    let url;
    try { url = new URL(src, location.href); } catch (_) { return; }
    if (!['https:', 'blob:', 'data:'].includes(url.protocol)) return;
    src = url.href;
    if (seen.has(src)) return;
    seen.add(src);
    list.push({tid, hasVideo: isVideo, hasImg: !isVideo, src, vSrc: isVideo ? src : '', iSrc: isVideo ? '' : src,
      dur: video && Number.isFinite(video.duration) ? video.duration : 0, byteLen, sourceOptions});
  }
  document.querySelectorAll('[data-testid^="hatch-chat-attachment-presentation-"]').forEach(el => add(el, el.getAttribute('data-testid') || ''));
  document.querySelectorAll('div[class*="hatch-agent-bubble-bg"] img, div[class*="hatch-agent-bubble-bg"] video, div[class*="hatch-agent-bubble-bg"] a[href]').forEach(el => add(el, el.matches('video') ? 'video' : 'agent-media'));
  document.querySelectorAll('video').forEach(el => add(el, 'video'));
  return list;
})()
