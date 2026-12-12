
(() => {
  const btns = Array.from(document.querySelectorAll('button[aria-label]')).filter(b => {
    const al = b.getAttribute('aria-label') || '';
    return /remove\s*attachment|移除附件|删除附件|移除|删除/i.test(al);
  });
  btns.forEach(b => b.click());
  Array.from(document.querySelectorAll('input[type="file"]')).forEach(inp => { inp.value = ''; });
  return btns.length;
})()
