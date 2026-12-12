"use strict";
// Small transport adapter: the UI is embedded in WKWebView, business logic is Rust.
(() => {
  const native = window.__TAURI__?.core;
  if (!native) return;
  const { invoke, Channel } = native;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, options = {}) => {
    if (typeof input !== "string" || !/^\/(admin|v1)\//.test(input)) return originalFetch(input, options);
    const body = options.body ? JSON.parse(options.body) : null;
    if (input === "/v1/chat/completions" && body?.stream) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({start(controller) {
        let sent = "";
        const push = text => {
          if (!text.startsWith(sent)) return;
          const delta = text.slice(sent.length); sent = text;
          if (delta) controller.enqueue(encoder.encode(`data: ${JSON.stringify({choices:[{delta:{content:delta}}]})}\n\n`));
        };
        const onEvent = new Channel(); onEvent.onmessage = e => push(e.text || "");
        invoke("chat_stream", {body, onEvent}).then(result => {
          push(result.text || ""); controller.enqueue(encoder.encode("data: [DONE]\n\n")); controller.close();
        }).catch(error => controller.error(new Error(String(error))));
      }});
      return new Response(stream,{headers:{"Content-Type":"text/event-stream"}});
    }
    try {
      const data = await invoke("api_request", {method:options.method || "GET",path:input,body});
      return new Response(JSON.stringify(data),{status:200,headers:{"Content-Type":"application/json"}});
    } catch(error) {
      return new Response(JSON.stringify({error:{message:String(error)}}),{status:400,headers:{"Content-Type":"application/json"}});
    }
  };
  window.embongDesktop = {
    isDesktop:true,
    openMediaFolder:()=>invoke("open_media_folder"),
    openExternal:url=>invoke("open_external",{url}),
    saveCookieExtension:()=>invoke("save_cookie_extension"),
    chooseDownloadFolder:()=>invoke("choose_download_folder"),
    exportMediaFiles:({filenames=[],targetDir=""})=>invoke("export_media_files",{filenames,targetDir}),
    setZoomFactor:factor=>invoke("set_zoom",{factor}).catch(console.error),
    getZoomFactor:()=>1
  };
  const events = new Channel();
  events.onmessage = event => window.dispatchEvent(new CustomEvent("muse:update",{detail:event}));
  invoke("subscribe_updates",{onEvent:events}).catch(console.error);
  document.addEventListener("click",async event=>{
    const a=event.target.closest("a[download]");
    if(!a)return;
    if(a.getAttribute("href")==="/admin/extension.zip"){
      event.preventDefault();
      try{await window.embongDesktop.saveCookieExtension();}
      catch(error){alert(String(error));}
      return;
    }
    let url;try{url=new URL(a.href)}catch{return}
    if(url.hostname!=="127.0.0.1"||!url.pathname.startsWith("/v1/media/"))return;
    event.preventDefault();
    try{
      const filename=decodeURIComponent(url.pathname.slice("/v1/media/".length));
      const folder=await window.embongDesktop.chooseDownloadFolder();
      if(!folder.canceled)await window.embongDesktop.exportMediaFiles({filenames:[filename],targetDir:folder.folderPath});
    }catch(e){alert(String(e));}
  });
})();
