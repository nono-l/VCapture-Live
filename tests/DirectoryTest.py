from playwright.sync_api import sync_playwright
from pathlib import Path
import os,sys
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox','--disable-gpu'])
    p=b.new_page(viewport={'width':375,'height':760},is_mobile=True,has_touch=True)
    p.set_default_timeout(3500)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.route("https://static.showroom-live.com/**",lambda r:r.abort())
    p.set_content(Path('build/dir-sample.html').read_text())
    assert p.locator('a').count()==1
    assert 'bad()' in p.locator('a strong').inner_text()
    p.locator('input').fill('abc')
    assert p.locator('a').count()==1
    p.locator('button',has_text='音楽').click()
    assert p.locator('a').count()==1
    p.locator('input').fill('見つからない')
    assert p.locator('p').is_visible() and not p.locator('a').count()
    p.locator('input').fill('')
    assert p.locator('a').get_attribute('href')=='https://vcapture.invalid/pick/39211'
    assert not errors,errors
    print('PASS literal room names, width normalization, search, missing results, duplicate genres and selection link')
    if len(sys.argv)>1:
        p.goto('about:blank')
        p.set_content(Path('build/dir-live.html').read_text(),wait_until='domcontentloaded')
        n=p.locator('a').count()
        assert n>0 and p.evaluate("data.some(r=>r.image.startsWith('https://static.showroom-live.com/'))")
        for w in (320,390,720):
            p.set_viewport_size({'width':w,'height':720})
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        p.set_viewport_size({'width':390,'height':844})
        p.screenshot(path="build/directory.png")
        p.locator('button').nth(3).click()
        assert 0<p.locator('a').count()<=n
        title=p.locator('a strong').first.inner_text()
        p.locator('input').fill(title)
        assert p.locator('a').count()>0
        assert not errors,errors
        print('PASS live response in mobile browser, genre, room search and layout at 320, 390, 720 px')
    b.close()
