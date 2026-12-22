"""Run after tests/run.sh. Requires Python Playwright, Chromium and CHROMIUM_PATH."""
import base64
import io
import os
from pathlib import Path
import zipfile
from playwright.sync_api import sync_playwright

project = Path(__file__).resolve().parents[1]
assets = Path(os.environ.get("STUDIO_TEST_DIR", project / "app/src/main/assets/studio"))
origin = "https://appassets.androidplatform.net/"
def serve(route):
    url = route.request.url
    if url.startswith(origin):
        path = (assets / url[len(origin):].split("?")[0]).resolve()
        assert path.is_relative_to(assets)
        if path.is_file():
            return route.fulfill(path=path)
    route.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],
        args=['--disable-gpu','--autoplay-policy=no-user-gesture-required'])
    page = browser.new_page(viewport={'width':393,'height':806},is_mobile=True,has_touch=True)
    page.set_default_timeout(15000)
    page.route("**/*", serve)
    errors = []
    page.on("pageerror",lambda exc:errors.append(str(exc)))
    page.on("dialog",lambda dialog:dialog.accept())
    page.add_init_script("""window.StudioHost={
      sound(data) {
        if([...atob(data)].some(c=>c.charCodeAt(0)>0))window.heard=true;
      },
      save(name,size){
        window.blocks=[]; window.size=size; window.total=0;
        setTimeout(()=>vcSaveNext(0),0); return true;
      },
      write(data){
        blocks.push(data); window.total+=atob(data).length;
        if(total<size)vcSaveNext(total);else vcSaved();
      }
    }""")
    def wait_for(expression):
        for _ in range(120):
            if page.evaluate(expression):
                return
            page.wait_for_timeout(120)
        raise AssertionError(expression)
    page.goto(origin+"index.html")
    page.get_by_text('OK（閉じる）',exact=False).first.click()
    wait_for('!!vcSize()')
    first = page.evaluate("vcFrame(360,640,true)")
    assert base64.b64decode(first).startswith(b'\xff\xd8')
    play = page.get_by_title('先頭へ戻る',exact=True).locator('xpath=preceding-sibling::button[1]')
    play.click()
    wait_for('window.heard === true')
    page.wait_for_timeout(600)
    assert first != page.evaluate("vcFrame(360,640,true)")
    play.click()
    page.evaluate("vcStop()")
    page.locator('input[type=file]').first.set_input_files(project/'build/test/VCapture-Sample.zip')
    page.get_by_text('このまま使う',exact=True).first.click()
    page.get_by_text('capture_002',exact=True).first.wait_for(state='attached')
    page.get_by_text('メニュー',exact=False).first.click()
    page.get_by_text('保存',exact=True).first.click()
    page.get_by_text('プロジェクトをZIP保存',exact=True).first.click()
    page.get_by_text('このまま保存',exact=True).first.click()
    wait_for('window.size>0 && window.size===window.total')
    raw = b''.join(map(base64.b64decode,page.evaluate('window.blocks')))
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        assert z.testzip() is None
        assert 'project.json' in z.namelist()
        assert len([name for name in z.namelist() if name.endswith('.mp4')])==2
        assert 'assets/main.wav' in z.namelist()
    assert not errors, errors
    print('PASS Studio offline preview, motion, audio tap, ZIP import and export')
    browser.close()
