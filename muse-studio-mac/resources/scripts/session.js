(async () => {
  const r = await fetch('https://muse.ai/api/session',{credentials:'include',signal:AbortSignal.timeout(15000)});
  if (!r.ok) return {http_status:r.status,status:'unauthorized'};
  return await r.json();
})()
