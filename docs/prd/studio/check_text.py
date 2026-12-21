from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome")
    p = b.new_page(offline=True, viewport={"width":1440,"height":900})
    errors = []
    p.on('pageerror', lambda e:errors.append(str(e)))
    p.set_default_timeout(5000)
    p.goto(Path("index.html").resolve().as_uri())
    def click(a):
        p.locator(f'[data-do="{a}"]:visible').last.click()
    def shot(name):
        p.wait_for_timeout(400)
        p.screenshot(path=name+".png")
    click("start")
    assert "公众号" in p.inner_text("#tabs"), "缺少公众号正文入口"
    click("tab:3")
    assert p.locator(".postText").count()==1
    p.wait_for_timeout(2700)
    shot("x-post")
    click("reading:thread")
    assert p.locator(".postText").count()==3
    shot("x-thread")
    click("tab:4")
    assert p.locator("#stage article h1").count()==1
    assert p.locator("#stage article h2").count()>=2
    shot("wechat")
    click("reading:share")
    click("reading:article")
    click("wordEdit")
    p.fill("#wordBody","")
    click("wordSave")
    assert p.is_visible("#wordBody")
    p.fill("#wordBody","仅公众号可见的改稿")
    click("wordSave")
    p.reload()
    assert "仅公众号可见的改稿" in p.inner_text("#stage")
    for width in (1440,1024,390):
        p.set_viewport_size({"width":width,"height":844})
        for t in (3,4):
            click("tab:"+str(t))
            assert p.evaluate("document.querySelector('#stage').scrollWidth<=document.querySelector('#stage').clientWidth+1")
            assert not p.locator("#stage .gallery").count()
            if t==3:assert "仅公众号" not in p.inner_text("#stage")
    click("tab:0")
    assert p.locator(".thumbs button").count()==5
    assert not errors,errors
    print("PASS text previews")
