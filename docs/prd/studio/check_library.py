from pathlib import Path
from playwright.sync_api import sync_playwright
import sys
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 p=b.new_page(viewport={'width':1440,'height':900},offline=True)
 p.set_default_timeout(3000)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('request',lambda r:errors.append(r.url) if not r.url.startswith(('file:','data:','blob:')) else None)
 def click(a):
  p.locator('[data-do="'+a+'"]:visible').last.click()
  assert not errors,errors
 def shot(name):
  if '--shots' in sys.argv:
   p.wait_for_timeout(350)
   p.screenshot(path=str(Path(__file__).with_name(name+'.png')))
 p.goto(Path(__file__).with_name('index.html').resolve().as_uri()+'#sources')
 assert not errors,errors
 shot('sources')
 click('ds-diskRoot:0')
 assert '湖岸.mov' not in p.inner_text('#diskContext')
 click('ds-diskEntry:0')
 assert '湖岸.mov' in p.inner_text('#diskContext') and '小舟' not in p.inner_text('#diskContext')
 click('ds-diskEntry:0');shot('directory')
 p.fill('#diskNote','仅供选片')
 click('ds-diskOverview');click('ds-diskEntry:0')
 assert '仅供选片' in p.inner_text('#diskContext')
 click('ds-diskUp')
 assert '仅供选片' not in p.inner_text('#diskContext')
 print(p.evaluate('typeof window.showDirectoryPicker'))
 click('ds-all')
 click('ds-wiki');shot('wiki')
 click('ds-editWiki');p.fill('#opinion','优先拍雾。');click('ds-saveOpinion')
 click('ds-versions');click('ds-restoreOpinion:0')
 assert '小舟' in p.inner_text('.author')
 click('ds-mkdir');p.fill('#folderName','观察');click('ds-create')
 click('ds-all');click('ds-read:10001');click('ds-organize');click('ds-access')
 assert '只读' in p.inner_text('#sheet')
 p.check('#writeAccess')
 click('ds-original:10001');click('ds-organize');p.fill('#renameDoc','新名');click('ds-move')
 assert '新名' in p.inner_text('#sheet h1')
 click('ds-undo');click('ds-wiki');click('ds-newWiki');p.locator('[name=evidence]').first.check();p.fill('#wikiTitle','拍摄构图');click('ds-saveWiki')
 click('ds-read:2');click('ds-editWiki');p.fill('#opinion','样本缺乏代表性');click('ds-saveOpinion')
 click('ds-citeWiki');p.press('#input','Enter');click('apply')
 click('sources');click('ds-wiki');click('ds-read:2');click('ds-research')
 assert '2%' in p.inner_text('#sheet') and '样本缺乏代表性' in p.inner_text('.author')
 p.wait_for_timeout(2600);shot('conflict')
 click('home');click('audit');click('approve');assert '失效' in p.inner_text('#drawer')
 click('dismiss');click('sources');click('ds-wiki');click('ds-read:2');click('ds-fix:0:0')
 assert '更正公告' in p.input_value('#body')
 click('apply');click('audit');click('approve');assert p.evaluate('cur().v[0].approved')
 click('sources');click('ds-access');click('ds-revoke')
 click('ds-all');p.fill('#catalogSearch','相机市场');assert not p.locator('.item').count()
 click('ds-access');click('ds-forget');click('ds-purge');p.reload()
 assert '相机市场' not in p.inner_text('#catalog')
 click('home');assert p.evaluate("cur().v[0].body.includes('2%')")
 for w,h in [(1280,760),(1024,768),(768,920),(390,844)]:
  p.set_viewport_size({'width':w,'height':h})
  click('sources')
  for a in ['ds-all','ds-wiki','ds-access']:
   click(a)
   assert p.evaluate("document.documentElement.scrollWidth<=innerWidth && ['#sheet','#catalog','.rail'].every(x=>document.querySelector(x).scrollWidth<=document.querySelector(x).clientWidth+1)"),(w,a)
  click('home')
 assert not errors,errors
 print('PASS library')
