(async () => {
  const r = await fetch('https://muse.ai/api/session',{credentials:'include',signal:AbortSignal.timeout(8000)});
  if (!r.ok) return false;
  const d = await r.json();
  if (d.status==='assigned' && d.vm_id && d.vm_state!=='RUNNING') {
    const w = await fetch('https://muse.ai/api/hatch/vm/wake',{
      method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(8000),
      body:JSON.stringify({vm_id:d.vm_id,retry_count:0,connect_attempt_id:crypto.randomUUID()})
    });
    return w.ok;
  }
  return true;
})()
