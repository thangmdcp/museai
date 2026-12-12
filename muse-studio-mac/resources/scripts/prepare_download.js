(async () => {
  const src=__SOURCE_JSON__;
  const u=new URL(src,location.href);
  if (!['https:','blob:','data:'].includes(u.protocol)) throw new Error('Invalid media source');
  const response=await fetch(src,{signal:AbortSignal.timeout(40000)});
  if (!response.ok) throw new Error('Media download HTTP '+response.status);
  const limit=512*1024*1024;
  if(Number(response.headers.get('content-length'))>limit) throw new Error('Media exceeds 512 MB');
  const reader=response.body.getReader(),chunks=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
    if(size>limit){await reader.cancel();throw new Error('Media exceeds 512 MB');}chunks.push(value);}
  const blob=new Blob(chunks,{type:response.headers.get('content-type')||''});
  window.__museDownload=blob;
  return {size:blob.size,mime:blob.type};
})()
