/* Local, read-only discovery. Return only a normalized public path or room ID.
   No network requests, cookies, form values, page HTML or script data. */
(()=>{
  'use strict';
  const official=u=>u.protocol==='https:' && !u.username && !u.password && !u.port &&
    (u.hostname==='www.showroom-live.com' || u.hostname==='showroom-live.com');
  const here=new URL(location.href);
  if(window!==window.top || !document.body || !official(here))return '';
  function room(raw,legacy=false){
    if(!raw || raw.length>2048 || /[\\\u0000-\u001f]/.test(raw))return '';
    let u;
    try {u=new URL(raw,here.href);}catch(_){return '';}
    if(!official(u))return '';
    const m=/^\/r\/([a-zA-Z0-9_.~-]{1,128})\/?$/.exec(u.pathname);
    if(m)return '/r/'+m[1];
    if(/^\/room\/(profile|fan_club)\/?$/.test(u.pathname)){
      const ids=u.searchParams.getAll('room_id');
      if(ids.length===1 && /^[1-9][0-9]{0,11}$/.test(ids[0]))return ids[0];
    }
    if(legacy){
      const old=/^\/([a-zA-Z0-9_.~-]{1,128})\/?$/.exec(u.pathname);
      if(old && !/^(r|room|rooms|live|login|logout|signup|register|mypage|my_page|user|account|event|events|ranking|follow|broadcast|settings|shop|support|api|search|onlive|timeline|notice|profile|home|index|terms|privacy|fan_room|help|management)$/i.test(old[1]))
        return '/r/'+old[1];
    }
    return '';
  }
  const current=room(here.href);
  const exact=/^(?:マイルーム|自分のルーム|あなたのルーム|私のルーム|自分の配信ルーム|マイ配信ルーム|MyRoom)(?:はこちら|を見る|を開く|へ|へ移動|のURL|URL)?$/i;
  const own=new Set(), shared=new Set(), meta=new Set();
  const compact=s=>(s||'').replace(/\s+/g,'');
  const chrome=e=>!e.closest('[contenteditable],form,pre,code,[role=log],[role=feed],article,.comment,.chat,.timeline');
  let encoder=false, controls=false;
  for(const e of document.querySelectorAll('h1,h2,h3,h4,legend,label,button,[role=tab],span,div,li,a')){
    if(e.childElementCount || !chrome(e) || !e.firstChild || e.firstChild.nodeType!==3 || e.firstChild.length>45)continue;
    const text=compact(e.firstChild.data);
    if(/^(外部エンコーダー?設定|ExternalEncoderSettings?)$/i.test(text))encoder=true;
    if(/^(ライブ開始|ライブ終了|配信開始|配信終了|OBS|OBS設定|配信設定|テスト配信|ライバーテーマ)$/.test(text))controls=true;
  }
  const studio=encoder && controls;
  for(const e of document.querySelectorAll('a[href]')){
    if(!chrome(e))continue;
    const href=e.getAttribute('href');
    if(!href || href.startsWith('#') || href.startsWith('?'))continue;
    const icon=e.querySelector('img[alt]');
    const label=[e.getAttribute('aria-label'),e.title,e.textContent,icon && icon.alt].map(compact);
    if(label.some(t=>exact.test(t))){
      const value=room(href,true);
      if(value)own.add(value);
    }
    if(studio && (label.some(t=>/^(ルームURL|ルームを見る|ルームを開く|配信ルームへ|ルームプロフィール|シェア|共有)$/i.test(t)) || e.matches('[rel~=bookmark]'))){
      const value=room(href);
      if(value)shared.add(value);
    }
  }
  for(const e of document.querySelectorAll('head link[rel~=canonical],head meta[property="og:url"]')){
    const value=room(e.getAttribute('href')||e.getAttribute('content'));
    if(value)meta.add(value);
  }
  if(studio){
    for(const e of document.querySelectorAll('[data-share-url],[data-clipboard-text],[data-room-url]')){
      if(!chrome(e))continue;
      for(const k of ['data-share-url','data-clipboard-text','data-room-url']){
        const raw=e.getAttribute(k);
        if(!raw || !/^(?:https:\/\/|\/r\/)/i.test(raw))continue;
        const value=room(raw);
        if(value)shared.add(value);
      }
    }
    if(current)shared.add(current);
    for(const value of meta)shared.add(value);
  }
  // A candidate is never proof of ownership. Ambiguity must not overwrite a saved room.
  const unique=set=>set.size===1?set.values().next().value:'';
  if(own.size>1)return 'many';
  if(own.size===1){
    const mine=unique(own);
    if(studio && [...shared].some(v=>v!==mine))return 'many';
    return 'mine:'+mine;
  }
  if(studio && shared.size){
    return shared.size===1?'mine:'+unique(shared):'many';
  }
  if(current)return 'view:'+current;
  const old=room(here.href,true);
  if(old && old===unique(meta))return 'view:'+old;
  return '';
})()
