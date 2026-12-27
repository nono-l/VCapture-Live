import {build} from 'esbuild';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const outdir='../app/src/main/assets/studio';
fs.mkdirSync(outdir,{recursive:true});
// Each hook must match exactly as many times as listed, or the build stops.
const hooks=[
  ['ref=${canvasRef}', 'id="vcStage" ref=${canvasRef}',1],
  // Clean live picture, drawn at the newest playhead. The scene objects tell the
  // host when an edit makes saved pictures stale.
  ['reportPreviewFrameMs(currentTime,', `window.vcScene = {clips,deckMap,mutedLanes,soloLanes,soloGroupIds,bgConfig,audioData,recordedVocal,vocalMixConfig,duration:Number(audioData?.duration)||0};
      window.vcTime = () => livePlayheadRef.current.live ? livePlayheadRef.current.t : currentTime;
      window.vcStageRender = (ctx,width,height,shadow) => {
        const t = window.vcTime();
        renderStageFrame({
          ctx,width,height,currentTime:t,clips,deckMap,mutedLanes,soloLanes,soloGroupIds,
          selectedClipId:null,snapGuides:null,showSafeZone:false,bgConfig,
          audioLevel:getAudioEnergyAtTime(audioData, t) * (isPlaying ? 1 : 0.65),vocalAudioLevel,isExport:true,
          shadowQuality:shadow || resolvePreviewShadow(isPlaying)
        });
      };
      reportPreviewFrameMs(currentTime,`,1],
  // While sending, the host may draw the editor preview less often.
  ['if (frameGateRef.current && !frameGateRef.current(performance.now())) return;',
   'if ((window.vcGate && !window.vcGate(performance.now())) || (frameGateRef.current && !frameGateRef.current(performance.now()))) return;',1],
  // Rehearsal can play the work again from the start until every picture is saved.
  ['if (nextT >= audioData.duration) {','if (nextT >= audioData.duration) {\n        if (window.vcEnded) window.vcEnded();',2],
  ['startSegmentedMainAt, startWholeMainAt, startMainSmartAt]);\n\n  // Immediately start or jump playback',
   'startSegmentedMainAt, startWholeMainAt, startMainSmartAt]);\n  window.vcPlay = () => { if (!isPlaying) void togglePlay(); };\n\n  // Immediately start or jump playback',1],
  ['.connect(actx.destination)', '.connect(window.vcBus(actx))',-1],
  ['new (window.AudioContext || window.webkitAudioContext)();','new AudioContext({sampleRate:48000});',-1],
];
const result=await build({
  entryPoints:['src/app.js','src/exportRenderWorker.js'],outdir,bundle:true,format:'esm',target:'chrome100',
  define:{'process.env.NODE_ENV':'"production"'},metafile:true,legalComments:'inline',
  plugins:[{name:'studio-preview',setup(b){
    b.onLoad({filter:/[/\\]app\.js$/},arg=>{
      let contents=fs.readFileSync(arg.path,'utf8');
      for(const [from,to,count] of hooks){
        const found=contents.split(from).length-1;
        if(count<0 ? found<1 : found!==count) throw Error('Studio hook needs review: '+from.slice(0,60));
        contents=contents.replaceAll(from,to);
      }
      return {contents,loader:'js'};
    });
  }}]
});
for(const f of ['index.html','capture.js','vcTap.js']) fs.copyFileSync(f,outdir+'/'+f);
execFileSync('node_modules/.bin/tailwindcss',['-i','style.css','-o',outdir+'/editor.css','--content','./src/*.js,./index.html','--minify'],{stdio:'inherit'});
const deps=new Set(Object.keys(result.metafile.inputs).filter(k=>k.startsWith('node_modules/')).map(k=>k.split('/').slice(1,k.startsWith('node_modules/@')?3:2).join('/')));
deps.add('tailwindcss');
let notice='VERMILION STUDIO v8.2.0 (GPL-2.0-or-later)\nAndroid integration in V Capture Live 0.8.15. Canvas identification, preview pacing, playback repeat and Web Audio output adapted for live preview.\n'+fs.readFileSync('src/vendor/LICENSE-lamejs.txt','utf8');
for(const d of deps){
  const dir='node_modules/'+d+'/';
  const pkg=JSON.parse(fs.readFileSync(dir+'package.json','utf8'));
  notice+='\n\n'+pkg.name+' '+pkg.version+' '+pkg.license+'\n';
  for(const l of fs.readdirSync(dir).filter(x=>/^license|^licence/i.test(x))) notice+=fs.readFileSync(dir+l,'utf8')+'\n';
}
fs.writeFileSync(outdir+'/NOTICE.txt',notice);

// Offline ESM dependencies for compatible WordPress editor ZIPs. Keep one React instance.
fs.writeFileSync(outdir+'/hooks.json',JSON.stringify(hooks));
const bridges={
 'react':"import React from 'react';export default React;export const {useState,useEffect,useRef,useCallback,useMemo,useLayoutEffect,useReducer,useContext,useId,useTransition,createElement,Fragment,createContext,memo,lazy,Suspense}=React;",
 'client':"export {createRoot} from 'react-dom/client';",
 'htm':"export {default} from 'htm';",
 'jszip':"export {default} from 'jszip';",
 'ag-psd':"export * from 'ag-psd';",
 'mp4-muxer':"export * from 'mp4-muxer';",
 'mediabunny':"export * from 'mediabunny';",
 'webm-muxer':"export * from 'webm-muxer';"
};
const scratch='runtime-src';
fs.mkdirSync(scratch,{recursive:true});
for(const [key,code] of Object.entries(bridges))fs.writeFileSync(scratch+'/'+key+'.js',code);
await build({entryPoints:Object.keys(bridges).map(k=>scratch+'/'+k+'.js'),outdir:outdir+'/runtime',bundle:true,
  format:'esm',splitting:true,target:'chrome100',legalComments:'inline',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
fs.rmSync(scratch,{recursive:true});
