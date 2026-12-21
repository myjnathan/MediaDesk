from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 p=b.new_page(offline=True)
 p.set_default_timeout(3000)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.goto(Path(__file__).with_name('index.html').resolve().as_uri()+'#sources')
 def go(a):p.locator('#nav [data-do="'+a+'"]').click()
 p.fill('#input','围绕留白@')
 p.fill('#findDoc','雾气')
 p.locator('dialog [data-do="useDoc"]').click()
 ref=p.inner_text('#sources')
 assert ref and p.input_value('#catalogSearch')==''
 p.evaluate("window.original=document.querySelector('#input')")
 for width in (1440,1280,1024,768,390):
  p.set_viewport_size({'width':width,'height':844})
  for a in ('sources','library','tasks','home'):
   go(a)
   assert p.evaluate("original===document.querySelector('#input') && !document.querySelector('dialog[open]')")
   assert p.locator('#nav .on').get_attribute('data-do')==a
   assert p.input_value('#input')=='围绕留白' and p.inner_text('#sources')==ref
   if width:
    pos=p.locator('#input').bounding_box()
    assert pos and pos['y']+pos['height']<=845,(width,a,pos)
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,a)
   if width==1440 and a in ('library','tasks'):p.wait_for_timeout(270);p.screenshot(path=str(Path(__file__).with_name(a+'.png')))
  print(width,'OK')
 go('tasks')
 p.press('#input','Enter')
 assert p.is_visible('#body') and p.locator('#nav .on').get_attribute('data-do')=='home'
 assert not errors,errors
 print('PASS navigation')
