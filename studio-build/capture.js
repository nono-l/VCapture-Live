// V Capture's local Studio host. Only the composition is drawn into this canvas.
// 0.4.5: the page pushes frames itself on its own timer instead of waiting for
// the app to ask for each one. A frame is drawn once per playback position and
// saved by the app, so later passes reuse saved pictures instead of drawing them
// again. When drawing cannot keep up, the page lowers shadow quality and drawing
// size and skips frames, and the app repeats the last picture.
(() => {
  const output=document.createElement('canvas'), work=document.createElement('canvas');
  let sound=false;
  const host=()=>window.StudioHost;
  window.vcSize=()=>{
    const c=document.getElementById('vcStage');
    return c && window.vcStageRender && c.width && c.height ? c.width+'x'+c.height : '';
  };
  // Draw one clean frame of size w x h. scale<1 draws smaller and stretches.
  const draw=(w,h,scale,shadow)=>{
    const stage=document.getElementById('vcStage');
    const fit=Math.min(w/stage.width,h/stage.height);
    const sw=Math.max(1,Math.round(stage.width*fit)), sh=Math.max(1,Math.round(stage.height*fit));
    const rw=Math.max(1,Math.round(sw*scale)), rh=Math.max(1,Math.round(sh*scale));
    if(work.width!==rw || work.height!==rh){work.width=rw; work.height=rh;}
    if(output.width!==w || output.height!==h){output.width=w;output.height=h;}
    const a=work.getContext('2d');
    a.save();
    try { window.vcStageRender(a,rw,rh,shadow); } finally { a.restore(); }
    const b=output.getContext('2d',{alpha:false});
    b.fillStyle='#000'; b.fillRect(0,0,w,h);
    b.drawImage(work,0,0,rw,rh,Math.floor((w-sw)/2),Math.floor((h-sh)/2),sw,sh);
  };
  // Synchronous single frame (kept for tests and as a fallback).
  window.vcFrame=(w,h,withSound)=>{
    sound=!!withSound; setTaps();
    if(!window.vcSize()) return '';
    draw(w,h,1,null);
    return output.toDataURL('image/jpeg',0.88).split(',')[1];
  };

  // ---- JPEG encoding off the main thread ----
  let encoder=null;
  const encoderSource=`self.onmessage=async e=>{
    const {id,bitmap,w,h,q}=e.data;
    try{
      const c=new OffscreenCanvas(w,h), g=c.getContext('2d',{alpha:false});
      g.drawImage(bitmap,0,0);bitmap.close();
      const blob=await c.convertToBlob({type:'image/jpeg',quality:q});
      const url=new FileReaderSync().readAsDataURL(blob);
      self.postMessage({id,data:url.slice(url.indexOf(',')+1)});
    }catch(err){self.postMessage({id,data:''});}
  };`;
  const encoderReady=()=>{
    if(encoder!==null) return encoder;
    encoder=false;
    try{
      if(typeof OffscreenCanvas==='function' && typeof createImageBitmap==='function'){
        const w=new Worker(URL.createObjectURL(new Blob([encoderSource],{type:'text/javascript'})));
        w.onmessage=e=>finish(e.data.id,e.data.data);
        w.onerror=()=>{w.terminate();encoder=false;cap.busy=0;};
        encoder=w;
      }
    }catch(_){encoder=false;}
    return encoder;
  };

  // ---- Live capture loop ----
  // Each level trades picture quality for less work on the page's main thread.
  const LEVELS=[
    {scale:1,shadow:null,every:1},
    {scale:1,shadow:'lite',every:1},
    {scale:0.75,shadow:'lite',every:1},
    {scale:0.5,shadow:'off',every:1},
    {scale:0.5,shadow:'off',every:2},
    {scale:0.5,shadow:'off',every:3},
  ];
  const cap={on:false,w:0,h:0,fps:8,period:125,repeat:false,timer:0,next:0,tick:0,
    busy:0,sent:0,level:0,ema:0,n:0,calm:0,stuck:0,
    scene:null,version:0,sig:'',total:0,reported:0,replay:0,drawn:0,reused:0,lastDraw:0};
  const SCENE=['clips','deckMap','mutedLanes','soloLanes','soloGroupIds','bgConfig','audioData','recordedVocal','vocalMixConfig'];
  const sceneChanged=()=>{
    const s=window.vcScene;
    if(!s) return false;
    const old=cap.scene;
    cap.scene=s;
    if(!old) return true;
    for(const k of SCENE) if(old[k]!==s[k]) return true;
    return false;
  };
  const syncCache=()=>{
    if(sceneChanged()) cap.version++;
    const sig=cap.w+'x'+cap.h+'@'+cap.fps+'#'+cap.version;
    if(sig!==cap.sig){cap.sig=sig;const h=host();if(h&&h.reset)h.reset(sig);}
    const d=(window.vcScene&&window.vcScene.duration)||0;
    cap.total=d>0?Math.ceil(d*cap.fps-1e-6):0;
  };
  const budget=()=>Math.min(cap.period*0.35,40);
  const report=force=>{
    const h=host();
    const now=performance.now();
    if(h && h.level && (force || now-cap.reported>1000)){
      cap.reported=now;
      try{h.level(cap.level,Math.round(cap.ema),cap.total);}catch(_){}
    }
  };
  const adapt=cost=>{
    cap.ema=cap.n?cap.ema*0.75+cost*0.25:cost;cap.n++;
    const b=budget();
    if(cap.n>=4 && cap.ema>b && cap.level<LEVELS.length-1){
      cap.level++;cap.n=0;cap.calm=0;report(true);
    }else if(cap.ema<b*0.45){
      if(++cap.calm>=40 && cap.level>0){cap.level--;cap.n=0;cap.calm=0;report(true);}
    }else cap.calm=0;
  };
  // Keep the editor's own preview lighter while sending. Its clock keeps running.
  let gateLast=0;
  window.vcGate=now=>{
    if(!cap.on) return true;
    // Once every picture comes from the saved set, the page has time for a smoother preview again.
    const idle=now-cap.lastDraw>2000;
    const fps=Math.max(cap.fps,idle?24:cap.level>=3?10:cap.level>=2?15:24);
    const iv=1000/fps;
    if(gateLast && now-gateLast<iv-2) return false;
    gateLast=gateLast && now-gateLast<iv*2?gateLast+iv:now;
    return true;
  };
  const finish=(id,data)=>{
    if(id!==cap.sent) return;
    const job=cap.busy;cap.busy=0;
    if(!job || !cap.on || !data) return;
    const h=host();if(!h) return;
    // A frame drawn before an edit is shown once but never saved.
    const key=job.sig===cap.sig?job.key:-1;
    try{h.frame(data,key);}catch(_){}
  };
  const capture=()=>{
    if(!cap.on || !window.vcSize()) return;
    const h=host();if(!h) return;
    syncCache();
    const t=window.vcTime?window.vcTime():0;
    // Frame k stands for the time from k/fps up to (k+1)/fps.
    const key=cap.total && t>=0 ? Math.min(cap.total-1,Math.floor(t*cap.fps+1e-6)) : -1;
    // A saved picture costs almost nothing. Use it whenever it exists.
    if(key>=0 && h.cached && h.cached(key)){cap.reused++;return;}
    if(cap.busy){
      // The encoder is still busy with the previous picture.
      if(performance.now()-cap.busy.at>2000){cap.busy=0;}
      else if(++cap.stuck>=3){cap.stuck=0;adapt(budget()*2);}
      return;
    }
    cap.stuck=0;
    const L=LEVELS[cap.level];
    if(cap.tick++%L.every!==0) return;
    const t0=performance.now();
    draw(cap.w,cap.h,L.scale,L.shadow);
    cap.drawn++;cap.lastDraw=performance.now();
    const job={key,sig:cap.sig,at:t0};
    const enc=encoderReady();
    if(enc){
      cap.busy=job;const id=++cap.sent;
      createImageBitmap(output).then(bitmap=>{
        if(cap.busy!==job || !encoder){bitmap.close();if(cap.busy===job)cap.busy=0;return;}
        encoder.postMessage({id,bitmap,w:cap.w,h:cap.h,q:0.85},[bitmap]);
      },()=>{if(cap.busy===job)cap.busy=0;});
      adapt(performance.now()-t0);
    }else{
      const data=output.toDataURL('image/jpeg',0.85).split(',')[1];
      adapt(performance.now()-t0);
      try{h.frame(data,key);}catch(_){}
    }
    report(false);
  };
  const loop=()=>{
    cap.timer=0;
    if(!cap.on) return;
    try{capture();}catch(_){cap.busy=0;}
    const now=performance.now();
    cap.next+=cap.period;
    if(cap.next<now-cap.period) cap.next=now;
    cap.timer=setTimeout(loop,Math.max(1,cap.next-now));
  };
  // Called by the app when sending starts, and again if no picture arrived for a while.
  window.vcStart=(w,h,fps,withSound,repeat)=>{
    sound=!!withSound;setTaps();
    cap.repeat=!!repeat;
    fps=Math.max(1,fps|0);
    const same=cap.on && cap.w===w && cap.h===h && cap.fps===fps;
    if(same && cap.timer) return;
    cap.w=w;cap.h=h;cap.fps=fps;cap.period=1000/fps;
    if(!cap.on){cap.level=0;cap.ema=0;cap.n=0;cap.calm=0;}
    cap.on=true;cap.busy=0;gateLast=0;
    if(cap.timer)clearTimeout(cap.timer);
    cap.next=performance.now();loop();
    report(true);
  };
  window.vcNewProject=()=>{
    cap.sent++;cap.busy=0;cap.scene=null;cap.sig='';cap.version++;
  };
  window.vcStop=()=>{
    sound=false;setTaps();
    cap.on=false;cap.busy=0;cap.repeat=false;
    if(cap.timer){clearTimeout(cap.timer);cap.timer=0;}
    if(cap.replay){clearTimeout(cap.replay);cap.replay=0;}
  };
  // Rehearsal: when the work ends before every picture is saved, play it again from the start.
  window.vcEnded=()=>{
    if(!cap.on || !cap.repeat || !cap.total) return;
    const h=host();
    let have=0;try{have=h&&h.count?h.count():0;}catch(_){}
    if(have>=cap.total-Math.floor(cap.total/50)) return;   // stop when 98% or more are saved
    if(cap.replay)clearTimeout(cap.replay);
    cap.replay=setTimeout(()=>{cap.replay=0;if(cap.on && cap.repeat && window.vcPlay)window.vcPlay();},700);
  };
  window.vcStatus=()=>({on:cap.on,level:cap.level,ema:cap.ema,total:cap.total,version:cap.version,
    sig:cap.sig,drawn:cap.drawn,reused:cap.reused,worker:!!encoder,taps:taps.size});

  // ---- Audio tap ----
  const toBase64=bytes=>{
    let s='';
    for(let i=0;i<bytes.length;i+=0x2000)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x2000));
    return btoa(s);
  };
  const taps=new Set();
  const setTaps=()=>{for(const p of taps){try{p.postMessage(sound);}catch(_){}}};
  const deliver=buffer=>{
    const h=host();
    if(sound && h)h.sound(toBase64(new Uint8Array(buffer)));
  };
  const legacyTap=(ctx,bus)=>{
    const tap=ctx.createScriptProcessor(2048,2,2);
    bus.connect(tap);tap.connect(ctx.destination);
    const samples=new Int16Array(4096);
    tap.onaudioprocess=e=>{
      if(!sound || !host())return;
      for(let ch=0;ch<2;ch++){
        const src=e.inputBuffer.getChannelData(ch);
        for(let i=0;i<src.length;i++)samples[i*2+ch]=Math.max(-32768,Math.min(32767,Math.round(src[i]*32767)));
      }
      deliver(samples.buffer);
    };
  };
  const buses=new WeakMap();
  // The worklet copies the mix on the audio thread, so a busy page delays the
  // samples a little but no longer loses them.
  window.vcBus=ctx=>{
    if(buses.has(ctx))return buses.get(ctx);
    const bus=ctx.createGain();
    bus.connect(ctx.destination);
    buses.set(ctx,bus);
    let attached=false;
    const fallback=()=>{if(!attached){attached=true;legacyTap(ctx,bus);}};
    try{
      if(!ctx.audioWorklet || typeof AudioWorkletNode!=='function')throw 0;
      ctx.audioWorklet.addModule('vcTap.js').then(()=>{
        if(attached)return;
        const node=new AudioWorkletNode(ctx,'vc-tap',{numberOfInputs:1,numberOfOutputs:1,
          outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',channelInterpretation:'speakers'});
        node.port.onmessage=e=>deliver(e.data);
        bus.connect(node);node.connect(ctx.destination);
        attached=true;taps.add(node.port);node.port.postMessage(sound);
      }).catch(fallback);
    }catch(_){fallback();}
    return bus;
  };

  // Hold one Blob only after the editor actually requests a download. Android
  // chooses the destination. The native writer pulls successive 48 KiB blocks.
  let pending=null;
  document.addEventListener('click',async e=>{
    const a=e.target.closest?.('a[download]');
    if(!a || !window.StudioHost)return;
    e.preventDefault();
    if(pending){alert('前のファイルを保存中です。');return;}
    if(!/^(blob:|data:)/.test(a.href))return;
    try{
      pending=true;
      pending=await (await fetch(a.href)).blob();
      if(!pending.size || !StudioHost.save(a.download,pending.size)) pending=null;
    }catch(_){pending=null;alert('ファイルを準備できませんでした。');}
  },true);
  const click=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(){
    const attach=!this.isConnected && this.hasAttribute('download');
    if(attach)document.body.appendChild(this);
    try {click.call(this);} finally {if(attach)this.remove();}
  };
  window.vcSaveNext=async offset=>{
    try{
      const chunk=await pending.slice(offset,offset+49152).arrayBuffer();
      StudioHost.write(toBase64(new Uint8Array(chunk)));
    }catch(_){StudioHost.write('');}
  };
  window.vcSaved=()=>{pending=null;};
})();

// Project changes use the editor's existing import handler, including its ZIP checks.
// A real tap inside the WebView opens the chooser. No file data crosses a JS bridge.
(()=>{
  const projectInput=()=>Array.from(document.querySelectorAll('input[type=file]')).find(input=>{
    const types=input.accept.toLowerCase().split(',').map(s=>s.trim());
    return types.includes('.zip') && types.includes('.json') && types.includes('.psd') && !input.multiple;
  });
  const remove=()=>document.getElementById('vcChangeProject')?.remove();
  // The editor may clear the file input before the audio conversion prompt closes.
  const blocked=()=>!!projectInput()?.files.length || Array.from(document.querySelectorAll(
    '.fixed.inset-0[class*="bg-black/"],[role="dialog"][aria-modal="true"]'
  )).some(el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden');
  window.vcDismissProject=remove;
  window.vcChooseProject=()=>{
    remove();
    const input=projectInput();
    if(!input || input.disabled || blocked())return false;
    const dialog=document.createElement('dialog');
    if(typeof dialog.showModal!=='function')return false;
    dialog.id='vcChangeProject';
    dialog.style.cssText='margin:auto;padding:20px;border:1px solid #476379;border-radius:14px;max-width:90vw;background:#162332;color:#f5f9ff;line-height:1.6;font:15px sans-serif';
    const title=document.createElement('strong');title.textContent='次のプロジェクトを開く';
    const info=document.createElement('p');
    info.style.cssText='margin:14px 0;max-width:22em;line-height:1.65';
    info.textContent='配信には準備中の画面を表示しています。今の編集を残すときは、先に編集画面で保存してください。';
    dialog.append(title,info);
    const button=(title,primary,click)=>{
      const b=document.createElement('button');b.type='button';b.textContent=title;
      b.style.cssText='width:100%;padding:12px 5px;margin-top:6px;border-radius:7px;font-weight:600;background:'+(primary?'#86efd2;color:#112a29':'#283848;color:#f2f6ff');
      b.addEventListener('click',()=>{remove();click();});dialog.append(b);
    };
    button('ファイルを選択',true,()=>{if(input.isConnected && !input.disabled)input.click();});
    button('編集画面に戻る',false,()=>{});
    document.body.append(dialog);dialog.addEventListener('cancel',remove);dialog.showModal();return true;
  };
  window.vcProjectReady=()=>{
    if(document.getElementById('vcChangeProject') || blocked())return 'busy';
    return window.vcSize();
  };
})();
