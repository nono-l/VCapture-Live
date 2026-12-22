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

    page.evaluate("""() => {
      window.sentFrames=0;
      window.StudioHost.frame=(data,key)=>{if(data)window.sentFrames++;};
      vcStart(640,360,8,true,false);
    }""")
    wait_for("window.sentFrames>0")
    page.evaluate("vcStop()")
    assert page.evaluate("vcChooseProject()")
    assert page.evaluate("vcProjectReady()") == 'busy'
    page.get_by_role("button",name="編集画面に戻る",exact=True).click()
    assert 'x' in page.evaluate("vcProjectReady()")
    sample=project/'build/test/VCapture-Sample.zip'
    for name in ('capture_002','changed_002'):
        page.evaluate("vcStop()")
        sent=page.evaluate("sentFrames")
        assert page.evaluate("vcChooseProject()")
        with page.expect_file_chooser() as pick:
            page.get_by_role("button",name="ファイルを選択",exact=True).click()
        data=io.BytesIO()
        with zipfile.ZipFile(sample) as original, zipfile.ZipFile(data,'w') as result:
            for file in original.namelist():
                payload=original.read(file)
                if file=='project.json':
                    payload=payload.replace(b'capture_002',name.encode())
                result.writestr(file.replace('capture_002',name),payload)
        page.evaluate("vcNewProject()")
        pick.value.set_files({'name':name+'.zip','mimeType':'application/zip','buffer':data.getvalue()})
        page.get_by_text("このまま使う",exact=True).first.wait_for()
        assert page.evaluate("vcProjectReady()") == 'busy'
        page.get_by_text("このまま使う",exact=True).first.click()
        page.get_by_text(name,exact=True).first.wait_for(state='attached')
        wait_for("vcProjectReady() && vcProjectReady()!=='busy'")
        page.wait_for_timeout(400)
        assert page.evaluate("sentFrames")==sent
        page.evaluate("vcStart(640,360,8,true,false)")
        wait_for("sentFrames>"+str(sent))
    assert not errors, errors
    print('PASS Studio chooser cancel, two ZIP imports, busy gate, no frames during hold and manual restart')
    browser.close()
