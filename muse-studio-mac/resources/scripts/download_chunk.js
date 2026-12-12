(async () => {
  if (!window.__museDownload) throw new Error('Download state lost');
  const bytes=new Uint8Array(await window.__museDownload.slice(__OFFSET__,__END__).arrayBuffer());
  let text='';
  for(let i=0;i<bytes.length;i+=32768) text+=String.fromCharCode(...bytes.subarray(i,i+32768));
  return btoa(text);
})()
