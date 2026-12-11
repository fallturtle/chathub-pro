"""Run after preparing two temporary test sessions; never log credentials."""
import asyncio
import json
from pathlib import Path
from uuid import uuid4

from playwright.async_api import async_playwright
from lovable_playwright_defaults import signed_in_context

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = Path('/tmp/browser/security-access')


async def request(page, path, method='GET', body=None, allow_error=False):
    config = dict(line.split('=', 1) for line in (ROOT / '.env').read_text().splitlines()
                  if line.startswith('VITE_SUPABASE_') and '=' in line)
    url = config['VITE_SUPABASE_URL'].strip('"\'')
    key = config['VITE_SUPABASE_PUBLISHABLE_KEY'].strip('"\'')
    result = await page.evaluate('''async ({url, key, path, method, body}) => {
      const session = Object.keys(localStorage).map(key => {
        try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
      }).find(value => value?.access_token && value?.user?.id);
      if (!session) throw new Error('Test session missing');
      const response = await fetch(`${url}/rest/v1/${path}`, {
        method, headers: { apikey: key, Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json', Prefer: 'return=representation' },
        ...(body === null ? {} : {body: JSON.stringify(body)})
      });
      const text = await response.text();
      return { status: response.status, data: text ? JSON.parse(text) : null,
        userId: session.user.id };
    }''', dict(url=url, key=key, path=path, method=method, body=body))
    if not allow_error:
        assert result['status'] < 300, f'Access check failed with status {result["status"]}'
    return result


async def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        first = await browser.new_context(storage_state=str(OUTPUT / 'first-user.json'))
        second = await signed_in_context(browser)
        a, b = await first.new_page(), await second.new_page()
        await a.goto('http://localhost:8080/app', wait_until='domcontentloaded')
        await b.goto('http://localhost:8080/app', wait_until='domcontentloaded')
        await a.get_by_placeholder('Find or start a chat').wait_for(timeout=30000)
        await b.get_by_placeholder('Find or start a chat').wait_for(timeout=30000)
        own_a = await request(a, 'profiles?select=id,username')
        own_b = await request(b, 'profiles?select=id,username')
        aid, bid = own_a['userId'], own_b['userId']
        assert any(row['id'] == aid for row in own_a['data']), 'Own profile must be readable'
        name = 'privacy_' + uuid4().hex[:10]
        await request(b, f'profiles?id=eq.{bid}', 'PATCH',
                      dict(username=name, display_name=name, description='Private test description'))
        assert (await request(a, f'profiles?id=eq.{bid}&select=*'))['data'] == [], 'Unrelated profile must be hidden'
        for table in ('site_settings', 'retention_settings'):
            assert (await request(a, f'{table}?select=*'))['data'] == [], f'{table} must be administrator-only'
            print(f'PASS: ordinary members cannot read {table}')
        directory = (await request(a, 'rpc/search_member_directory', 'POST', dict(query_text=name)))['data']
        assert len(directory) == 1 and directory[0]['id'] == bid
        assert set(directory[0]) == {'id', 'username', 'display_name', 'avatar_color', 'avatar_url'}
        assert (await request(a, 'rpc/search_member_directory', 'POST', dict(query_text='p')))['data'] == []
        assert len((await request(a, 'rpc/search_member_directory', 'POST', dict(query_text='pr')))['data']) <= 10
        print('PASS: username discovery exposes only bounded names and avatars')
        space_id = str(uuid4())
        await request(a, 'spaces', 'POST', dict(id=space_id, name='Privacy test',
                      slug='privacy-' + uuid4().hex[:10], owner_id=aid, visibility='public'))
        try:
            await request(b, 'space_members', 'POST', dict(space_id=space_id, user_id=bid, role='member'))
            assert (await request(a, f'profiles?id=eq.{bid}&select=description'))['data'][0]['description'] == 'Private test description'
            print('PASS: shared-space members retain full profile access')
            await request(a, f'space_members?space_id=eq.{space_id}&user_id=eq.{bid}', 'PATCH', dict(banned=True))
            deleted = await request(b, f'space_members?space_id=eq.{space_id}&user_id=eq.{bid}', 'DELETE', allow_error=True)
            assert deleted['status'] >= 400, 'Banned accounts must not erase their membership'
            reinsertion = await request(b, 'space_members', 'POST', dict(space_id=space_id, user_id=bid, role='member'), allow_error=True)
            assert reinsertion['status'] >= 400, 'Banned accounts must not replace their membership'
            membership = (await request(a, f'space_members?space_id=eq.{space_id}&user_id=eq.{bid}&select=banned'))['data']
            assert membership[0]['banned'] is True, 'Ban must survive leave/rejoin attempts'
            manager_delete = await request(a, f'space_members?space_id=eq.{space_id}&user_id=eq.{bid}', 'DELETE', allow_error=True)
            assert manager_delete['status'] >= 400, 'Managers must unban before removing banned records'
            code = (await request(a, f'space_join_codes?space_id=eq.{space_id}&select=join_code'))['data'][0]['join_code']
            await b.goto('http://localhost:8080/app', wait_until='domcontentloaded')
            await b.get_by_title('Join / Browse', exact=True).click()
            await b.get_by_role('tab', name='Join with code').click()
            await b.get_by_placeholder('abc12345').fill(code)
            await b.get_by_role('button', name='Join space', exact=True).click()
            await b.get_by_text('You are banned from this space', exact=True).wait_for()
            await b.get_by_role('tab', name='Browse public').click()
            await b.get_by_role('dialog').locator('div').filter(has=b.get_by_text('Privacy test', exact=True)).filter(has=b.get_by_role('button', name='Join', exact=True)).last.get_by_role('button', name='Join', exact=True).click()
            await b.get_by_text('You are banned from this space', exact=True).first.wait_for()
            assert '/app/s/' not in b.url, 'Banned join paths must not navigate into the space'
            print('PASS: actual invite-code and public-space join buttons reject banned accounts')
            await request(a, f'space_members?space_id=eq.{space_id}&user_id=eq.{bid}', 'PATCH', dict(banned=False))
            await request(b, f'space_members?space_id=eq.{space_id}&user_id=eq.{bid}', 'DELETE')
            await request(b, 'space_members', 'POST', dict(space_id=space_id, user_id=bid, role='member'))
            print('PASS: bans survive deletion and reinsertion; unbanned members can leave and rejoin')
        finally:
            await request(a, f'spaces?id=eq.{space_id}', 'DELETE')
        assert (await request(a, f'profiles?id=eq.{bid}&select=*'))['data'] == []
        await a.reload(wait_until='domcontentloaded')
        await a.get_by_placeholder('Find or start a chat').fill(name)
        target = a.get_by_role('button').filter(has_text=name)
        await target.wait_for()
        await a.screenshot(path=str(OUTPUT / 'directory.png'))
        await target.click()
        await a.wait_for_url('**/app/dm/*')
        await a.locator('header').get_by_text(name, exact=True).wait_for()
        assert (await request(a, f'profiles?id=eq.{bid}&select=description'))['data'][0]['description'] == 'Private test description'
        await a.screenshot(path=str(OUTPUT / 'conversation.png'))
        print('PASS: real username search opens a named DM and grants participant profile access')
        await browser.close()


if __name__ == '__main__':
    asyncio.run(main())