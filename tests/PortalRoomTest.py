"""Offline public-link discovery fixtures. The WebView's JS must not start any requests."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright
js=(Path(__file__).resolve().parents[1]/'app/src/main/assets/showroom-room.js').read_text()
home='https://www.showroom-live.com'
studio='<h2>外部エンコーダ設定</h2><button>OBS</button>'
menu='<nav><a href="/r/MyRoom_03?ref=fixture#here"><span>マイルーム</span></a></nav>'
other='<a href="/r/Else">おすすめ配信</a>'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--disable-gpu','--no-sandbox'])
    page=browser.new_page(viewport={'width':375,'height':690},is_mobile=True,has_touch=True)
    html=''
    requests=[]
    def intercept(route):
        requests.append(route.request.resource_type)
        route.fulfill(content_type='text/html',body='<!doctype html><html><meta charset="utf-8">'+html+'</html>')
    page.route('**/*',intercept)
    def check(path,body,expected,origin=home):
        global html
        html=body+'<input type="password" value="fixture"><textarea>fixture</textarea>'
        page.goto(origin+path)
        page.evaluate("""()=>{for (const [target,key] of [[HTMLInputElement.prototype,'value'],[HTMLTextAreaElement.prototype,'value'],[document,'cookie']])Object.defineProperty(target,key,{get(){throw Error('unnecessary read')}})}""")
        found=page.evaluate(js)
        assert found==expected,(path,found,expected)
        assert "fixture" not in found
    check('/',other,'')
    check('/login',other+'<input value="https://www.showroom-live.com/r/mistake">','')
    check('/r/Else',other+menu,'mine:/r/MyRoom_03')
    check('/r/Else/?from=fixture#stuff',other,'view:/r/Else')
    check('/room/profile?ref=fixture&room_id=1234',other,'view:1234')
    check('/room/profile?room_id=12&room_id=34',other,'')
    check('/room/fan_club?room_id=456',other,'view:456')
    check('/mypage','<a href="/room/profile?room_id=135&ref=fixture" aria-label="自分のルーム">profile</a>','mine:135')
    check('/mypage',menu+'<a href="/r/different">My Room</a>','many')
    check('/mypage','<a href="/room">マイルーム</a>','')
    check('/mypage','<a href="https://www.showroom-live.com.evil.invalid/r/wrong">マイルーム</a>','')
    check('/mypage','<a href="https://user@www.showroom-live.com/r/wrong">マイルーム</a>','')
    check('/mypage','<a href="http://www.showroom-live.com/r/wrong">マイルーム</a>','')
    check('/mypage','<a href="/r/test%2Ffixture">マイルーム</a>','')
    check('/mypage',menu,'','https://invalid.example')
    check('/mypage',menu,'','https://www.showroom-live.com:8443')
    check('/chat','<div role="log">'+menu+'</div>','')
    check('/event','<link rel="canonical" href="/r/else">'+other,'')
    check('/here','<link rel="canonical" href="/r/here">','view:/r/here')
    check('/studio',studio+other+'<a data-share-url="/r/LiveRoom?ref=fixture">共有</a>','mine:/r/LiveRoom')
    check('/studio',studio+menu+'<a data-room-url="/r/else">共有</a>','many')
    check('/studio',studio+'<a data-clipboard-text="fixture">コピー</a>','')
    check('/studio',studio+'<meta property="og:url" content="/r/late">','')
    page.evaluate("""()=>{document.body.insertAdjacentHTML('beforeend','<a href="/r/late">自分のルームへ</a>')}""")
    assert page.evaluate(js)=='mine:/r/late'
    page.evaluate("""()=>{document.body.replaceChildren();history.pushState({},'','/r/Second?ref=fixture')}""")
    assert page.evaluate(js)=='view:/r/Second'
    page.evaluate("""()=>{document.body.insertAdjacentHTML('beforeend','<iframe srcdoc="test"></iframe>')}""")
    assert page.frames[1].evaluate(js)==''
    assert all(t=='document' for t in requests),requests
    browser.close()
    print('PASS public URL, room ID, own links, foreign rooms, ambiguity, bad origins, late content, SPA, frame and field isolation')
