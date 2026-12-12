
(() => {
  const scope = document.querySelector('main, [class*="chat-scroll"], [class*="hatch-chat-scroll"]') || document.body;
  if (!scope) {
    return { cnt: 0, total: 0, txt: '', stop: false, tail: '', statusStep: '', productTitle: '' };
  }
  const bs = Array.from(scope.querySelectorAll('div[class*="hatch-chat-groupable-bubble"]'))
    .filter(b => /hatch-agent-bubble-bg/.test(b.className || ''));
  const nonEmpty = bs.filter(b => (b.innerText || '').trim().length > 0);
  const lastTxt = nonEmpty.length ? (nonEmpty[nonEmpty.length - 1].innerText || '').trim() : '';
  let productTitle = '';
  for (const b of nonEmpty) {
    const t = b.innerText || '';
    const m = t.match(/\[\[?\s*PRODUCT_TITLE\s*:\s*([^\]\n]+?)\s*\]?\]/i);
    if (m && m[1]) {
      productTitle = m[1].trim();
    }
  }
  const statusEl = document.querySelector('[data-testid="hatch-status-panel-sliding-surface"]');
  const statusHasSpinner = Boolean(
    statusEl &&
      statusEl.querySelector(
        '.animate-spin, svg.animate-spin, [role="progressbar"], [data-testid*="loading" i], [data-testid*="spinner" i]'
      )
  );
  const hasStop = Boolean(
    document.querySelector('[data-testid="hatch-composer-stop-button"]') ||
    document.querySelector('button[aria-label*="Stop" i]') ||
    document.querySelector('button[aria-label*="停止"]') ||
    statusHasSpinner
  );
  const statusLines = statusEl
    ? (statusEl.innerText || '')
        .split('\n')
        .map(s => s.trim())
        .filter(Boolean)
    : [];
  let statusStep = '';
  if (statusLines.length > 1) {
    const filtered = statusLines.filter(l => l !== 'Muse' && l !== '🎬' && l !== 'Today');
    statusStep = filtered.slice(0, 2).join(' · ');
  }
  const tail = document.body ? (document.body.innerText || '').slice(-700) : '';
  return {
    cnt: nonEmpty.length,
    total: bs.length,
    txt: lastTxt,
    stop: hasStop,
    statusStep,
    tail: [lastTxt.slice(-4000), statusLines.join('\n').slice(-1500), tail].join('\n'),
    productTitle,
  };
})()
