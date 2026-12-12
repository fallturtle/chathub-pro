import asyncio, runpy, base64
from pathlib import Path
from uuid import uuid4
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
request=runpy.run_path(str(Path(__file__).with_name('security-access.integration.py')))['request']
ROOT=Path(__file__).resolve().parents[2]
OUT=Path('/tmp/browser/private-files')
config=dict(line.split('=',1) for line in (ROOT/'.env').read_text().splitlines() if line.startswith('VITE_SUPABASE_') and '=' in line)
url=config['VITE_SUPABASE_URL'].strip('\"\''); key=config['VITE_SUPABASE_PUBLISHABLE_KEY'].strip('\"\'')
async def storage(page,path,method='GET',body=None,public=False):
 return await page.evaluate('''async ({url,key,path,method,body,publicRequest})=>{
 const session=Object.keys(localStorage).map(k=>{try{return JSON.parse(localStorage.getItem(k))}catch{return null}}).find(v=>v?.access_token);
 const r=await fetch(url+'/storage/v1/'+path+(method==='GET'?'?cacheNonce='+crypto.randomUUID():''),{method,cache:'no-store',headers:{apikey:key,...(!publicRequest?{Authorization:'Bearer '+session.access_token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const text=await r.text();return {status:r.status,text};}''',dict(url=url,key=key,path=path,method=method,body=body,publicRequest=public))
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  owner=await browser.new_context(storage_state=str(OUT/'owner.json'),viewport={'width':1280,'height':1800})
  member=await signed_in_context(browser,viewport={'width':1280,'height':1800})
  a,b=await owner.new_page(),await member.new_page()
  space=str(uuid4()); paths=[]
  try:
   for page in (a,b):
    await page.goto('http://localhost:8080/app',wait_until='domcontentloaded')
    await expect(page.get_by_placeholder('Find or start a chat')).to_be_visible()
   aid=(await request(a,'profiles?select=id'))['userId'];bid=(await request(b,'profiles?select=id'))['userId']
   await request(a,'spaces','POST',dict(id=space,name='Private file test',slug='files-'+uuid4().hex,owner_id=aid,visibility='private'))
   code=(await request(a,f'space_join_codes?space_id=eq.{space}&select=join_code'))['data'][0]['join_code']
   assert len(code)==48 and all(c in '0123456789abcdef' for c in code)
   print('PASS: new private spaces get 192-bit random join codes')
   channel=(await request(a,f'channels?space_id=eq.{space}&select=id'))['data'][0]['id']
   await a.goto(f'http://localhost:8080/app/s/{space}/c/{channel}',wait_until='domcontentloaded')
   await expect(a.get_by_role('button',name='Edit channel',exact=True)).to_be_visible()
   text='Private attachment regression contents'
   for filename,content,mime in [('private-check.txt',text.encode(),'text/plain'),('private-image.png',base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='),'image/png')]:
    await a.get_by_title('Add',exact=True).click()
    async with a.expect_file_chooser() as chooser:
     await a.get_by_role('button',name='File or image',exact=True).click()
    await (await chooser.value).set_files(dict(name=filename,mimeType=mime,buffer=content))
    await expect(a.get_by_role('button',name=filename,exact=True)).to_be_visible()
   await expect(a.get_by_role('img',name='private-image.png',exact=True)).to_be_visible()
   async with a.expect_download() as d:
    await a.get_by_role('button',name='private-check.txt',exact=True).click()
   download=await d.value;await download.save_as(str(OUT/'download.txt'))
   assert (OUT/'download.txt').read_text()==text
   print('PASS: real upload controls render image and download exact file contents')
   atts=(await request(a,'attachments?select=storage_path,name,url'))['data'];paths=[x['storage_path'] for x in atts if x['storage_path'] and x['storage_path'].startswith(aid+'/')]
   file_path=next(x['storage_path'] for x in atts if x['name']=='private-check.txt')
   assert (await storage(b,'object/authenticated/attachments/'+file_path))['status']>=400
   assert (await storage(a,'object/public/attachments/'+file_path,public=True))['status']>=400
   print('PASS: unrelated users and old public file URLs cannot retrieve uploads')
   await b.get_by_title('Join / Browse',exact=True).click();await b.get_by_role('tab',name='Join with code').click()
   await b.get_by_placeholder('abc12345').fill(code);await b.get_by_role('button',name='Join space',exact=True).click()
   await expect(b.get_by_role('button',name='private-check.txt',exact=True)).to_be_visible()
   assert (await storage(b,'object/authenticated/attachments/'+file_path))['status']==200
   print('PASS: secure code joins private space and grants current members file access')
   # Legacy rows retain compatibility without exposing their public URL.
   msg=(await request(a,f'messages?channel_id=eq.{channel}&select=id'))['data'][0]['id']
   await request(a,'attachments','POST',dict(message_id=msg,storage_path=file_path,url=url+'/storage/v1/object/public/attachments/'+file_path,name='legacy-check.txt',kind='file'))
   await a.reload(wait_until='domcontentloaded');await expect(a.get_by_role('button',name='legacy-check.txt',exact=True)).to_be_visible()
   async with a.expect_download() as d:
    await a.get_by_role('button',name='legacy-check.txt',exact=True).click()
   await (await d.value).save_as(str(OUT/'legacy.txt'));assert (OUT/'legacy.txt').read_text()==text
   print('PASS: migrated legacy file links still download inside authorized chats')
   await request(a,f'channels?id=eq.{channel}','PATCH',dict(type='locked'))
   await a.reload(wait_until='domcontentloaded')
   await a.get_by_role('button',name='Edit channel',exact=True).click()
   await a.get_by_placeholder('Leave blank to keep').fill('temporary-test-password')
   await a.get_by_role('dialog').get_by_role('button',name='Save',exact=True).click()
   await expect(a.get_by_role('dialog')).not_to_be_visible()
   await b.reload(wait_until='domcontentloaded')
   await expect(b.get_by_role('heading',name='This channel is locked',exact=True)).to_be_visible()
   await b.locator('input[type=password]').fill('temporary-test-password');await b.get_by_role('button',name='Unlock',exact=True).click()
   await expect(b.get_by_role('button',name='private-check.txt',exact=True)).to_be_visible()
   assert (await storage(b,'object/authenticated/attachments/'+file_path))['status']==200
   await request(b,f'channel_access?channel_id=eq.{channel}&user_id=eq.{bid}','DELETE')
   assert (await storage(b,'object/authenticated/attachments/'+file_path))['status']>=400
   print('PASS: locked-channel access removal immediately blocks fresh file downloads')
   await b.get_by_role('button',name='private-check.txt',exact=True).click()
   await expect(b.get_by_text('This file is unavailable or you no longer have access.',exact=True)).to_be_visible()
   await b.screenshot(path=str(OUT/'revoked.png'))
   await request(a,f'channels?id=eq.{channel}','PATCH',dict(type='general'))
   await request(b,f'space_members?space_id=eq.{space}&user_id=eq.{bid}','DELETE')
   assert (await storage(b,'object/authenticated/attachments/'+file_path))['status']>=400
   print('PASS: leaving the space also blocks retained file paths')
   # Avatar and space metadata lists no longer allow unrelated enumeration.
   avatar_path=aid+'/test-'+uuid4().hex+'.png';space_path=space+'/test.png'
   for bucket,path in [('avatars',avatar_path),('spaces',space_path)]:
    res=await a.evaluate('''async ({url,key,bucket,path})=>{const s=Object.keys(localStorage).map(k=>{try{return JSON.parse(localStorage.getItem(k))}catch{return null}}).find(v=>v?.access_token);return (await fetch(url+'/storage/v1/object/'+bucket+'/'+path,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+s.access_token,'Content-Type':'image/png'},body:new Uint8Array([137,80,78,71])})).status;}''',dict(url=url,key=key,bucket=bucket,path=path))
    assert res<300
    listed=await storage(b,'object/list/'+bucket,'POST',dict(prefix=path.rsplit('/',1)[0],limit=100))
    assert listed['status']==200 and listed['text']=='[]'
    own=await storage(a,'object/list/'+bucket,'POST',dict(prefix=path.rsplit('/',1)[0],limit=100))
    assert own['status']==200 and path.rsplit('/',1)[1] in own['text']
    assert (await storage(b,'object/public/'+bucket+'/'+path,public=True))['status']==200
    await storage(a,'object/'+bucket,'DELETE',dict(prefixes=[path]))
    print('PASS:',bucket,'listing is scoped while public display links remain usable')
  except Exception:
   print(await b.locator('body').aria_snapshot());await b.screenshot(path=str(OUT/'failure.png'));raise
  finally:
   if paths:await storage(a,'object/attachments','DELETE',dict(prefixes=paths))
   await request(a,f'spaces?id=eq.{space}','DELETE')
   await browser.close()
asyncio.run(main())
