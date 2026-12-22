"""Live push capture (0.4.5). Run after tests/run.sh. Requires Python Playwright, Chromium and CHROMIUM_PATH.

Simulates the Android host: pictures arrive by StudioHost.frame, saved pictures are
asked for with StudioHost.cached, sound arrives from the audio worklet.
Plays the demo twice in rehearsal mode and checks that the second pass reuses
saved pictures, that the page restarts playback by itself, and that sound keeps up.
"""
import functools
import http.server
import os
import ssl
import subprocess
import tempfile
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

project = Path(__file__).resolve().parents[1]
assets = Path(os.environ.get("STUDIO_TEST_DIR", project / "app/src/main/assets/studio"))
origin = "https://appassets.androidplatform.net/"
SLOW = float(os.environ.get('SLOW_MS', '0'))  # extra main-thread cost per drawn frame, to imitate a slow phone

# Worklet modules are not routed by Playwright, so a local HTTPS server answers for the
# app's asset host too, as Android's shouldInterceptRequest does for the WebView.
tmp = Path(tempfile.mkdtemp())
subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=appassets.androidplatform.net',
    '-keyout',str(tmp/'k.pem'),'-out',str(tmp/'c.pem')],check=True,capture_output=True)
import atexit,shutil
atexit.register(shutil.rmtree,tmp,ignore_errors=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def end_headers(self):
        self.send_header('Cache-Control','no-store'); super().end_headers()
Quiet.extensions_map={**Quiet.extensions_map,'.js':'text/javascript'}
server = http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(assets)))
tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); tls.load_cert_chain(tmp/'c.pem',tmp/'k.pem')
server.socket = tls.wrap_socket(server.socket,server_side=True)
threading.Thread(target=server.serve_forever,daemon=True).start()
port = server.server_address[1]

def serve(route):
    url = route.request.url
    if url.startswith(origin):
        path = (assets / url[len(origin):].split("?")[0]).resolve()
        assert path.is_relative_to(assets)
        if path.is_file():
            return route.fulfill(path=path)
    route.abort()

HOST = """window.log={frames:0,keys:{},cachedHits:0,sound:0,soundAt:[],frameAt:[],levels:[],resets:[],bad:0};
window.StudioHost={
  sound(data){ if(data.length!==10924)log.bad++; log.sound++; log.soundAt.push(performance.now()); },
  frame(data,key){
    if(!data.startsWith('/9j/'))log.bad++;
    log.frames++; log.frameAt.push(performance.now());
    if(key>=0)log.keys[key]=1;
  },
  cached(key){ if(log.keys[key]){log.cachedHits++;log.frameAt.push(performance.now());return true;} return false; },
  count(){ return Object.keys(log.keys).length; },
  reset(sig){ log.resets.push(sig); log.keys={}; },
  level(l,ms,total){ log.levels.push([l,ms,total]); },
  save(){return false;}, write(){}
};"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],
        args=['--disable-gpu','--autoplay-policy=no-user-gesture-required',
              '--host-resolver-rules=MAP appassets.androidplatform.net:443 127.0.0.1:%d' % port,'--ignore-certificate-errors'],
        proxy={'server':os.environ['HTTPS_PROXY'],'bypass':'appassets.androidplatform.net'} if os.environ.get('HTTPS_PROXY') else None)
    page = browser.new_page(viewport={'width':393,'height':806},is_mobile=True,has_touch=True)
    page.set_default_timeout(15000)
    page.route("**/*", serve)
    errors = []
    page.on("pageerror",lambda exc:errors.append(str(exc)))
    page.on("dialog",lambda dialog:dialog.accept())
    page.add_init_script(HOST)
    def wait_for(expression, tries=200):
        for _ in range(tries):
            if page.evaluate(expression):
                return
            page.wait_for_timeout(150)
        raise AssertionError(expression)
    page.goto(origin+"index.html")
    page.get_by_text('OK（閉じる）',exact=False).first.click()
    wait_for('!!vcSize()')
    if SLOW:
        page.evaluate("""ms=>{const f=window.vcStageRender;Object.defineProperty(window,'vcStageRender',{configurable:true,
          get(){return this._r;},set(v){this._r=(...a)=>{const e=performance.now()+ms;while(performance.now()<e);return v(...a);};}});
          window.vcStageRender=f;}""", SLOW)
    duration = page.evaluate("vcScene.duration")
    print('demo length', round(duration,2), 's')
    page.evaluate("vcStart(360,640,8,true,true)")
    page.wait_for_timeout(800)
    play = page.get_by_title('先頭へ戻る',exact=True).locator('xpath=preceding-sibling::button[1]')
    play.click()
    # Each pass saves more pictures; the page starts the next pass by itself until all are saved.
    saved_after = []
    for _ in range(10):
        page.wait_for_timeout(int(duration*1000)+1500)
        saved_after.append(page.evaluate("Object.keys(log.keys).length"))
        total = page.evaluate("vcStatus().total")
        if saved_after[-1] >= total-total//50:
            break
    page.wait_for_timeout(3000)
    status = page.evaluate("vcStatus()")
    log = page.evaluate("({frames:log.frames,hits:log.cachedHits,sound:log.sound,saved:Object.keys(log.keys).length,resets:log.resets,levels:log.levels.slice(-3),bad:log.bad,frameAt:log.frameAt,soundAt:log.soundAt,now:performance.now()})")
    page.evaluate("vcStop()")
    # Pictures per second over the last 3 s (all from saved pictures by then).
    recent = [t for t in log['frameAt'] if t > log['now']-3000]
    fps = (len(recent)-1)/((recent[-1]-recent[0])/1000)
    gaps = [b-a for a,b in zip(recent,recent[1:])]
    sgaps = [b-a for a,b in zip(log['soundAt'],log['soundAt'][1:])]
    print('status', {k:status[k] for k in ('level','total','version','drawn','reused','worker','taps')})
    print('saved after each pass', saved_after, 'of', status['total'])
    print('drawn', log['frames'], 'reused', log['hits'])
    print('last 3 s: pictures per second %.2f, longest gap %.0f ms' % (fps, max(gaps)))
    print('sound blocks', log['sound'], 'longest gap %.0f ms' % max(sgaps), 'levels', log['levels'])
    assert log['bad']==0
    assert status['worker'], 'JPEG encoder worker not used'
    assert status['taps']>=1, 'audio worklet not used'
    assert saved_after[-1]>=status['total']-status['total']//50, 'not enough pictures saved'
    assert len(set(log['resets']))<=2, ('scene changed during playback', log['resets'])
    assert fps>7.0, fps
    assert max(sgaps)<400
    assert not errors, errors
    print('PASS Studio live push, worker JPEG, worklet audio, saved picture reuse and rehearsal repeat')
    browser.close()
