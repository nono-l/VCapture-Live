import http.client,os,socket,subprocess,tempfile,time,urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright
with tempfile.TemporaryDirectory() as folder, sync_playwright() as playwright:
    root=Path(folder)
    browser=playwright.chromium.launch(executable_path=os.environ["CHROMIUM_PATH"],args=['--no-sandbox','--disable-gpu'])
    process=subprocess.Popen(['java','-cp','build/uploads','online.vtuder.vcapture.UploadHost',folder],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    try:
        url=process.stdout.readline().strip()
        u=urllib.parse.urlsplit(url)
        def act(op):
            print(op,file=process.stdin,flush=True)
            return process.stdout.readline().strip()
        def post(op,token='',body=b'',name='a.txt',size=3,origin=None):
            h={'Origin':origin or 'http://'+u.netloc,'X-VCapture':'1','X-Transfer':token,'X-File-Name':urllib.parse.quote(name),'X-File-Size':str(size),'Content-Type':'application/octet-stream'}
            c=http.client.HTTPConnection(u.netloc,timeout=3)
            c.request('POST',u.path+'files/'+op,body,h)
            r=c.getresponse();result=(r.status,r.read().decode());c.close()
            return result
        assert post('offer',origin='https://example.invalid')[0]==400
        for name in ['../a','a/b','.hidden','x\\y','bad\nname','a\u202efile']:
            assert post('offer',name=name)[0]==400
        assert post('offer',size=1073741825)[0]==413
        assert post('offer',size=0)[0]==400
        status,token=post('offer');assert status==200
        assert post('offer')[0]==409
        assert post('send',token,b'abc')[0]==400
        assert act('approve')=='ready'
        assert post('send','no',b'abc')[0]==404 and post('send',token,b'x')[0]==400
        assert post('send',token,b'abc')==(200,'done')
        assert post('send',token,b'abc')[0]==400 and (root/'a.txt').read_bytes()==b'abc'
        _,token=post('offer');assert act('expire')=='expired';assert post('send',token,b'abc')[0]==400
        print("PASS approval, limit, expiry, duplicate, origin, filename, transfer key, size")
        _,token=post('offer',size=100000,name='broken.zip');assert act('approve')=='ready'
        with socket.create_connection((u.hostname,u.port),timeout=3) as s:
            req=f'POST {u.path}files/send HTTP/1.1\r\nHost: {u.netloc}\r\nOrigin: http://{u.netloc}\r\nX-VCapture: 1\r\nX-Transfer: {token}\r\nContent-Type: application/octet-stream\r\nContent-Length: 100000\r\n\r\n'
            s.sendall(req.encode()+b'partial')
            time.sleep(.1)
        for i in range(40):
            if act('state')=='failed':break
            time.sleep(.05)
        assert act('state')=='failed' and len(list(root.iterdir()))==1
        print('PASS interrupted upload discarded')
        page=browser.new_page(viewport={'width':375,'height':812},is_mobile=True,has_touch=True)
        errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
        page.set_default_timeout(6000)
        page.goto(url)
        data=os.urandom(3145728)
        name='映像テスト + 01.zip'
        page.locator('#file').set_input_files({'name':name,'mimeType':'application/zip','buffer':data})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        def wait(text):
            page.wait_for_function("word=>document.querySelector('#transfer').textContent.includes(word)",arg=text)
        page.locator('#send').click();wait('90秒以内');assert act('deny')=='cancelled'
        wait('断られた');assert not (root/name).exists()
        page.locator('#send').click();wait('90秒以内');page.locator('#stop').click();wait('中止しました')
        assert act('state')=='cancelled'
        page.locator('#send').click();wait('90秒以内')
        assert act('approve')=='ready';wait('保存完了')
        assert (root/name).read_bytes()==data
        assert page.locator('#send').is_disabled() and not errors,errors
        assert page.request.get(url+urllib.parse.quote(name)).status==404
        page.screenshot(path='build/uploads/page.png',full_page=True)
        print('PASS mobile browser decline, cancel, retry, exact 3 MiB, Japanese filename, no readback')
    finally:
        browser.close()
        process.stdin.close()
        process.wait(timeout=5)
