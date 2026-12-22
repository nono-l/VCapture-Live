"""Local test of the in-app SHOWROOM panel controls. No account or network."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

layout=(Path(__file__).resolve().parents[1]/'app/src/main/assets/showroom-layout.js').read_text()
fixture="""<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{margin:0}.box{position:absolute;width:344px;height:206px;box-sizing:border-box;background:#eef;padding:8px}
#wrap{position:relative;transform:translate(100px,50px);width:130px;height:90px;overflow:hidden;z-index:1}
#tool{top:100px;left:220px;height:510px;width:510px}
#shade{position:fixed;inset:0;z-index:40000;background:black}
#obs{left:20px;top:22px}button{padding:14px}
</style>
<div id="obs" class=box><h2>外部エンコーダ設定</h2><button>OBS</button></div>
<div role="log" class=box><h2>アンケート</h2><button>投票開始</button></div>
<div id="wrap"><section id="tool" class=box><header>見出し</header>
<button id="test" onclick="window.clicked++">選択</button>
<input id="answer" value="private-opaque"><textarea>private-opaque</textarea></section></div>
<div id="shade"></div>
<script>window.clicked=0;</script>"""
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ["CHROMIUM_PATH"],args=["--disable-gpu","--no-sandbox"])
    for w,h in [(320,540),(393,760),(760,278),(1440,1024)]:
        page=b.new_page(viewport=dict(width=w,height=h),is_mobile=True,has_touch=True)
        page.route('**/*',lambda r:r.fulfill(content_type='text/html',body=fixture))
        page.goto('https://www.showroom-live.com/')
        def act(op,x=0,y=0):
            value=page.evaluate(layout+"('%s',%f,%f)"%(op,x/w,y/h))
            assert 'private' not in value
            return value
        def top():
            return page.evaluate("document.querySelector('[data-vcapture-082-front]')?.id")
        assert act('front')=='ok:0:1'
        assert act('poll')=='notfound' and top()=='obs'
        assert act('front')=='ok:0:0'
        original=page.locator('#tool').bounding_box()
        for index,title in enumerate(['アンケート','<span>投票</span><span>テロップ</span>','投票／テロップ','<img alt="アンケート設定">','<button aria-label="投票"></button>','Vote','ヘッダー']):
            page.locator('header').evaluate('(e,text)=>e.innerHTML=text',title)
            if index==6:
                page.locator('#tool').evaluate('e=>e.classList.add("js-enquete-window")')
            assert act('poll')=='ok:0:2' and top()=='tool',title
            r=page.locator('#tool').bounding_box()
            assert r['x']==r['y']==12 and r['width']<=w-24 and r['height']<=h-24,r
            assert page.evaluate('window.clicked')==index
            page.locator('#test').tap(timeout=2000)
            assert page.evaluate('window.clicked')==index+1
            assert act('front')=='ok:0:1' and top()=='obs'
            assert act('poll')=='ok:0:2' and top()=='tool'
            assert act('poll')=='ok:0:0' and top() is None
            assert original==page.locator('#tool').bounding_box()
            assert page.locator('#answer').input_value()=='private-opaque'
        assert act('poll')=='ok:0:2'
        page.locator('#tool').evaluate('e=>e.replaceWith(e.cloneNode(true))')
        page.locator('#tool').evaluate("e=>e.removeAttribute('data-vcapture-082-front')")
        assert act('poll')=='ok:0:2' and top()=='tool'
        assert act('reset')=='ok:0:0'
        page.locator('#wrap').evaluate('e=>e.remove()')
        assert act('poll')=='notfound'
        page.locator('#shade').evaluate("e=>e.style.cssText='width:200px;height:95px;inset:50px auto auto 70px'")
        assert act('pick',95,80).startswith('select:')
        assert act('raisePoll')=='ok:0:2' and top()=='shade'
        assert act('poll')=='ok:0:0'
        assert act('pick',95,80).startswith('select:')
        page.locator('#shade').evaluate("e=>e.style.left='90px'")
        assert act('raisePoll')=='moved' and top() is None
        page.goto('https://example.invalid/')
        assert act('poll')=='blocked'
        print('PASS',w,h,'poll/OBS switch, no auto-click, labels, containment, tap, reset, manual, origin')
        page.close()
    b.close()
