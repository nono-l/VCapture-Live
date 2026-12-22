import os,time,urllib.request as http,urllib.error,subprocess
from pathlib import Path
for _ in range(60):
    if Path('address').exists() and Path('address').stat().st_size:break
    time.sleep(.1)
url=Path('address').read_text()
def get(name):
    with http.urlopen(url+name,timeout=2) as response:return response.read()
for bad in [url.split('/')[2],url.split('/')[2]+'/no-session/']:
    try:http.urlopen('http://'+bad);raise AssertionError()
    except urllib.error.HTTPError as e:assert e.code==404
assert b'V Capture Live' in get('')
if os.getenv("CHROMIUM_PATH"):
    from playwright.sync_api import sync_playwright
    p=sync_playwright().start()
    browser=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox','--disable-gpu'])
    page=browser.new_page(viewport={"width":375,"height":800},is_mobile=True)
    page.on("pageerror",lambda e:print(str(e)[:100]))
    page.goto(url)
    page.locator('button').click(timeout=9000)
    page.wait_for_timeout(3200)
    print("Browser",page.locator('#msg').inner_text(),page.locator('#play').inner_text(),page.evaluate("document.querySelector('video').currentTime"))
    assert page.evaluate("document.querySelector('video').currentTime")>0
    page.screenshot(path="view.png")
    browser.close();p.stop()
for _ in range(80):
    if int(get("status").splitlines()[0])>=3:break
    time.sleep(.1)
playlist=get("live.m3u8").decode()
paths=[x for x in playlist.splitlines() if x.endswith('.ts')]
assert len(paths)>=3
for x in paths:Path(x).write_bytes(get(x))
Path("local.m3u8").write_text(playlist+'#EXT-X-ENDLIST\n')
subprocess.run(['ffmpeg','-v','error','-xerror','-i','local.m3u8','-map','0:v','-map','0:a','-f','null','-'],check=True)
print("HLS audio/video OK",len(paths))
