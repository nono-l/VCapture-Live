"""Test the edition launch check without an Android bridge, with the WebView route whitelist."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os, re
assets=Path(os.environ['STUDIO_TEST_DIR'])
origin='https://v0123456789abcdef0123456789abcdef.appassets.androidplatform.net/'
def serve(route):
    u=route.request.url
    path=u[len(origin):].split('?')[0]
    if u.startswith(origin) and '..' not in path and re.fullmatch(r'(index\.html|editor\.css|capture\.js|vcTap\.js|runtime/[a-zA-Z0-9_-]+\.js|engine/(vendor/)?[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,100}\.js)',path):
        route.fulfill(path=assets / path)
    else:
        route.abort()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--disable-gpu'])
    p=b.new_page(viewport={'width':348,'height':300},is_mobile=True)
    p.route('**/*',serve)
    p.goto(origin+'index.html')
    for i in range(60):
        if p.evaluate("(()=>{try{return !!(window.vcStart && window.vcTime && window.vcScene && window.vcPlay && window.vcSize() && window.vcFrame(160,90,false).startsWith('/9j/'))}catch(e){return false}})()"): break
        p.wait_for_timeout(450)
    else: raise AssertionError('launch probe')
    print('PASS edition probe without native bridge')
    b.close()
