(() => {
  const button = document.querySelector('[data-testid="hatch-composer-send-button"]') ||
    Array.from(document.querySelectorAll('button,[role=button]')).filter(x=>x.offsetParent!==null).find(x=>
      /发送|send/i.test(x.getAttribute('aria-label')||'') || /发送|send/i.test(x.getAttribute('data-testid')||'') || /^send$/i.test((x.innerText||'').trim()));
  if (button) {
    if (button.disabled) return 'disabled';
    button.click(); return 'clicked';
  }
  return 'no-button';
})()
