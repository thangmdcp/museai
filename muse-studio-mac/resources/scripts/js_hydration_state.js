
(() => {
  if (document.readyState !== 'complete') return 'loading';
  const bodyTxt = document.body ? (document.body.innerText || '') : '';
  if (
    !document.querySelector('textarea') &&
    (document.querySelector('[data-testid="native-auth-access-pane"]') ||
      bodyTxt.includes('Authentication required') ||
      /log in to muse|sign in to muse|create an account|continue with google|use another account/i.test(bodyTxt))
  ) {
    return 'logged-out';
  }
  const ta = document.querySelector('textarea');
  if (!ta) return 'no-ta';
  const h = document.querySelector('[data-hatch-shell-hydration-state]');
  if (h && h.getAttribute('data-hatch-shell-hydration-state') !== 'hydrated') return 'hydrating';
  if (bodyTxt.indexOf('Connecting...') !== -1) return 'connecting';
  if (ta.disabled) return 'input-disabled';
  return 'ready';
})()
