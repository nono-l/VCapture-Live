"""Test the bundled JS in isolated mobile and desktop Chromium documents. No network or real login."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

script=(Path(__file__).resolve().parents[1]/"app/src/main/assets/showroom-layout.js").read_text()
host="https://www.showroom-live.com/"
mock="""<!DOCTYPE html><html lang="ja"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>*{box-sizing:border-box}body{margin:0;background:#172330}
.window{position:fixed;left:20px;top:64px;background:#35425e;color:white;width:290px;height:182px;padding:8px}
#obs{top:40px;left:35px;background:#123831;z-index:3;overflow:auto;width:460px}
.tip{position:absolute;z-index:15;left:20px;top:20px;height:220px;width:310px}
#tipRoot{z-index:25}.label{display:block;padding:8px;width:130px}
</style>
<div id="obs" class="window"><h2>外部エンコーダ設定</h2><button>OBS</button>
<input readonly value="fixture-only"><button id="copy" onclick="window.clicked=true">コピー</button></div>
<div class="window" id="tipRoot"><div class="label">WELCOMEコメント</div>
<div class="tip" id="extra">参考イメージ</div></div>
</html>"""
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ["CHROMIUM_PATH"],args=["--disable-gpu","--no-sandbox"])
    for w,h in [(360,580),(412,730),(760,278),(1440,1024)]:
        page=b.new_page(viewport={'width':w,'height':h},device_scale_factor=2,is_mobile=True,has_touch=True)
        page.route("**/*",lambda r:r.fulfill(content_type="text/html",body=mock))
        page.goto(host)
        def act(op,x=110,y=143):
            value=page.evaluate(script+"('"+op+"',"+str(x/w)+","+str(y/h)+")")
            assert isinstance(value,str) and 'fixture' not in value
            return value
        def hit():
            return page.evaluate("document.elementFromPoint(110,143).closest('[id]').id")
        assert hit()=='extra'
        assert act("pick").startswith("select:1:2:")
        assert act("outer").startswith("select:2:2:")
        assert act("inner").startswith("select:1:2:")
        act("cancel");assert hit()=='extra'
        act("pick");act("outer");assert act("hide")=="ok:1:0"
        assert not page.locator("#tipRoot").is_visible()
        assert act("undo")=="ok:0:0";assert hit()=='extra'
        # An inline label inside a window can be removed on its own.
        page.evaluate("""()=>{
          const tip=document.getElementById('extra');
          tip.innerHTML='<span id="label" style="display:inline !important">イベント</span><button id="stay">OBS</button>';
        }""")
        x,y=page.locator('#label').evaluate("e=>{const r=e.getBoundingClientRect();return [r.x+3,r.y+3]}")
        assert act("pick",x,y).endswith(":DIV")
        assert act("inner").endswith(":SPAN")
        assert act("outer").endswith(":DIV")
        assert act("inner").endswith(":SPAN")
        assert act("hide")=="ok:1:0" and not page.locator('#label').is_visible()
        assert page.locator('#stay').is_visible()
        assert act("undo")=="ok:0:0"
        assert page.locator('#label').evaluate("e=>e.style.display==='inline' && e.style.getPropertyPriority('display')==='important'")
        # A floating SPAN with no DIV ancestor used to be unselectable.
        page.evaluate("""()=>{const s=document.createElement('span');s.id='solo';s.className='window';
          s.textContent='告知';s.style.zIndex=80;document.body.append(s)}""")
        assert hit()=='solo'
        assert act("pick").endswith(":SPAN")
        assert act("hide")=="ok:1:0" and hit()=='extra'
        assert act("undo")=="ok:0:0" and hit()=='solo'
        page.locator('#solo').evaluate('e=>e.remove()')
        page.reload()
        assert act("front")=="ok:0:1"
        page.locator("#copy").tap(timeout=1800)
        assert page.evaluate("window.clicked") is True
        assert act("front")=="ok:0:0"
        assert hit()=='extra'
        act("pick");page.eval_on_selector("#extra","el=>el.style.top='42px'")
        assert act("hide")=="moved"
        page.eval_on_selector("#tipRoot","el=>el.remove()")
        page.evaluate("""()=>{for(let n=1;n<=9;n++){const e=document.createElement(['span','div','section','aside','article','p','li','figure','img'][n-1]);
          e.className='window';e.id='panel'+n;e.style.zIndex=n+30;
          e.style.setProperty('display',n%2?'block':'flex',n%2?'important':'');
          if(n===7)e.style.opacity=0;
          document.body.append(e)}}""")
        for n in range(8):
            assert hit()=="panel"+str(9-n)
            assert act("pick").startswith("select:")
            assert act("hide")=="ok:"+str(n+1)+":0"
        assert hit()=='panel1'
        act("pick");assert act("hide")=="limit" and hit()=='panel1'
        assert act("undo")=="ok:7:0" and hit()=='panel2'
        assert page.eval_on_selector("#panel2","el=>el.style.display")=='flex'
        assert act("reset")=="ok:0:0" and hit()=='panel9'
        assert page.eval_on_selector("#panel9","el=>el.style.getPropertyPriority('display')")=='important'
        assert act("undo")=="empty"
        act("pick");act("hide")
        page.reload();assert act("undo")=='empty'
        page.goto("https://elsewhere.invalid/")
        assert act("pick")=="blocked"
        print("PASS",w,h,"inline SPAN, standalone SPAN, mixed layers, nesting, cancellation, OBS front + tap, changed position, 8/9 limit, undo/reset, reload, origin")
        page.close()
    page=b.new_page(viewport={'width':360,'height':580},is_mobile=True,has_touch=True)
    page.route("**/*",lambda r:r.fulfill(content_type="text/html",body="""<meta name="viewport" content="width=device-width,initial-scale=1">
        <body style="margin:0"><div id="z" style="position:absolute;left:240px;top:401px;width:90px;height:110px">test</div></body>"""))
    page.goto(host)
    c=page.context.new_cdp_session(page)
    c.send("Emulation.setPageScaleFactor",{"pageScaleFactor":2})
    for i in range(17):
        c.send('Input.dispatchTouchEvent',{'type':'touchStart' if i==0 else 'touchMove' if i!=16 else 'touchEnd',
            'touchPoints':[{'x':330-i*20,'y':560-33*i}] if i<16 else []})
    page.wait_for_timeout(410)
    xx,yy=page.evaluate("()=>[visualViewport.offsetLeft,visualViewport.offsetTop]")
    assert xx>100 and yy>160
    assert page.evaluate(script+"('pick',"+str((280-xx)/180)+","+str((445-yy)/290)+")").startswith("select:")
    assert page.evaluate(script+"('hide',0,0)")=="ok:1:0"
    assert not page.locator("#z").is_visible()
    page.evaluate("""() => {
      const panel=document.createElement('section');
      panel.style.cssText='height:310px;width:330px;position:absolute;top:10px;left:30px';
      panel.innerHTML='<h2>投票</h2><button>選択</button>';
      document.body.appendChild(panel);
    }""")
    assert page.evaluate(script+"('poll',0,0)")=="ok:1:2"
    assert page.evaluate("""() => {
      const r=document.querySelector('section').getBoundingClientRect(), v=visualViewport;
      return Math.abs(r.left-v.offsetLeft-12)<1 && Math.abs(r.top-v.offsetTop-12)<1 &&
        r.width<=v.width-23 && r.height<=v.height-23;
    }""")
    assert page.evaluate(script+"('poll',0,0)")=="ok:1:0"
    print("PASS zoomed + panned viewport and poll")
    b.close()
