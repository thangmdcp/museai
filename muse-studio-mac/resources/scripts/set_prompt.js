(() => {
  const text = __PROMPT_JSON__;
  const ta = document.querySelector('textarea');
  if (!ta || ta.disabled) throw new Error('Muse composer unavailable');
  ta.scrollIntoView({block:'center'}); ta.focus();
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')?.set;
  if (setter) setter.call(ta,text); else ta.value=text;
  ta.dispatchEvent(new Event('input',{bubbles:true}));
  ta.dispatchEvent(new Event('change',{bubbles:true}));
  return ta.value === text;
})()
