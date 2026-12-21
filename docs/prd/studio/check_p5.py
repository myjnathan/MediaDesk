from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome")
    p = b.new_page(offline=True, viewport={'width':1360,'height':880})
    errors = []
    p.on('pageerror', lambda e:errors.append(str(e)))
    p.on('request',lambda r:errors.append(r.url) if r.url.startswith(('http:', 'https:')) else None)
    p.set_default_timeout(9000)
    p.goto(Path("index.html").resolve().as_uri())
    def click(a):
        p.locator(f'[data-do="{a}"]:visible').last.click()
    def send(q):
        p.fill('#input',q)
        p.press('#input','Enter')
    def shot(name):
        p.wait_for_timeout(350)
        p.screenshot(path=name+'.png')
    click('start')
    click('audit');click('approve')
    old=p.inner_text('.copy')
    ask='如果精简文案，会删掉什么？先不要改。'
    send(ask)
    assert old==p.inner_text('.copy') and '交接作品' in p.inner_text('#tools'), '询问改变已审核原稿'
    send('现在精简当前配文')
    assert old!=p.inner_text('.copy') and '审核成品' in p.inner_text('#tools')
    click('new');send('给 X 写一条关于周末散步的英文纯文字短帖，不要配图。')
    p.wait_for_selector('.tab.on')
    assert p.inner_text('.tab.on')=='X 英文' and p.locator('.tab').count()==1
    assert 'walk' in p.inner_text('.postText').lower()
    before=p.inner_text('.postText')
    send(ask)
    assert before==p.inner_text('.postText') and 'v1' in p.inner_text('#tools')
    send('现在精简当前配文')
    assert len(p.inner_text('.postText'))<len(before) and 'v2' in p.inner_text('#tools')
    text='I took the long way home. The bakery was still open.'
    click('wordEdit');p.fill('#wordBody',text);click('wordSave')
    click('library');click('work:0');p.reload()
    assert p.inner_text('.postText')==text and 'v3' in p.inner_text('#tools')
    click('inbox')
    assert p.locator('#drawer [data-do^="review:0:"]').count()==0
    click('textReview:0:post')
    assert text in p.inner_text('#drawer') and 'v3' in p.inner_text('#drawer')
    click('textApprove')
    send('能不能精简一下？')
    click('textHandoff:0:post')
    assert p.input_value('#transfer')==text and '未发布' in p.inner_text('#drawer')
    shot('p5-handoff')
    click('copyTransfer')
    p.wait_for_function("document.querySelector('#copyStatus').innerText.includes('已复制') || document.querySelector('#copyStatus').innerText.includes('手动复制')")
    print(p.inner_text('#copyStatus'))
    assert '已复制' in p.inner_text('#copyStatus')
    click('dismiss')
    p.fill('#input','');p.press('#input','Meta+v')
    assert p.input_value('#input')==text
    p.fill('#input','')
    click('wordEdit');p.fill('#wordBody',text+' Again.');click('wordSave')
    assert 'v4' in p.inner_text('#tools') and '审核' in p.inner_text('#tools')
    click('textReview:0:post');click('textApprove')
    click('textHandoff:0:post')
    p.evaluate("Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true})")
    click('copyTransfer')
    assert '手动复制' in p.inner_text('#copyStatus')
    assert p.locator('#transfer').evaluate('(el)=>el.selectionEnd-el.selectionStart===el.value.length')
    click('dismiss')
    click('new');send('给小红书做一组山水摄影图文')
    p.wait_for_selector('.tab.on')
    assert p.locator('.tab').count()==1 and p.locator('.thumbs button').count()==5
    click('page:3');click('audit');click('approve');click('delivery')
    assert 'X 图文' not in p.inner_text('#drawer')
    click('handoff:0')
    assert '已回读' in p.inner_text('#drawer')
    click('dismiss')
    send('给 X 写一条英文短帖，主题是周末散步，不要配图')
    p.wait_for_selector('.postText')
    send('不要精简，只讨论')
    assert 'v1' in p.inner_text('#tools')
    click('wordEdit');click('wordSave')
    assert 'v1' in p.inner_text('#tools')
    assert not errors,errors
    print('PASS P5')
