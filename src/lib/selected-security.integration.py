"""Selected security regression checks with two disposable accounts."""
import asyncio
from pathlib import Path
import runpy
from uuid import uuid4

from playwright.async_api import async_playwright
from lovable_playwright_defaults import signed_in_context

request = runpy.run_path(str(Path(__file__).with_name('security-access.integration.py')))['request']
OUTPUT = Path('/tmp/browser/selected-security')


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        first = await browser.new_context(storage_state=str(OUTPUT / 'first-user.json'))
        second = await signed_in_context(browser)
        a, b = await first.new_page(), await second.new_page()
        for page in (a, b):
            await page.goto('http://localhost:8080/app', wait_until='domcontentloaded')
            await page.get_by_placeholder('Find or start a chat').wait_for(timeout=30000)
        aid = (await request(a, 'profiles?select=id'))['userId']
        bid = (await request(b, 'profiles?select=id'))['userId']
        space_id, event_id = str(uuid4()), str(uuid4())
        invite = 'test-' + uuid4().hex
        await request(a, 'spaces', 'POST', dict(id=space_id, name='Selected security test',
            slug='security-' + uuid4().hex, owner_id=aid, visibility='public'))
        try:
            channel = (await request(a, f'channels?space_id=eq.{space_id}&select=id'))['data'][0]['id']
            message = (await request(a, 'messages', 'POST', dict(channel_id=channel, author_id=aid,
                body='Security access regression message')))['data'][0]
            await request(a, 'invites', 'POST', dict(code=invite, space_id=space_id,
                created_by=aid, max_uses=1, uses=0))
            # Unrelated users cannot use privileged helpers as membership oracles.
            for name, args in (
                ('has_role', dict(_user_id=aid, _role='admin')),
                ('has_space_role', dict(_space=space_id, _user=aid, _min='owner')),
                ('is_space_member', dict(_space=space_id, _user=aid)),
                ('can_post_to_channel', dict(_channel=channel, _user=aid)),
                ('message_visible', dict(_msg=message, _user=aid)),
            ):
                assert (await request(b, 'rpc/' + name, 'POST', args))['data'] is False, name
                print('PASS: unrelated identity blocked in', name)
            assert (await request(a, 'rpc/can_post_to_channel', 'POST',
                dict(_channel=channel, _user=aid)))['data'] is True
            # Actual invite UI uses the atomic server-side join operation.
            await b.get_by_title('Join / Browse', exact=True).click()
            await b.get_by_role('tab', name='Join with code').click()
            await b.get_by_placeholder('abc12345').fill(invite)
            await b.get_by_role('button', name='Join space', exact=True).click()
            await b.wait_for_url('**/app/s/**', timeout=30000)
            assert (await request(a, f'invites?code=eq.{invite}&select=uses'))['data'][0]['uses'] == 1
            print('PASS: actual invitation joins and consumes exactly one use')
            await request(b, 'events', 'POST', dict(id=event_id, space_id=space_id,
                title='Original event', starts_at='2027-01-01T12:00:00Z', created_by=bid))
            await request(b, f'space_members?space_id=eq.{space_id}&user_id=eq.{bid}', 'DELETE')
            await request(b, f'events?id=eq.{event_id}', 'PATCH', dict(title='Unauthorized change'))
            assert (await request(a, f'events?id=eq.{event_id}&select=title'))['data'][0]['title'] == 'Original event'
            print('PASS: former members cannot update their events')
            await request(b, f'events?id=eq.{event_id}', 'DELETE')
            assert len((await request(a, f'events?id=eq.{event_id}&select=id'))['data']) == 1
            print('PASS: former members cannot erase their events')
            await request(a, 'space_members', 'POST', dict(space_id=space_id, user_id=bid, role='member'))
            await request(a, f'space_members?space_id=eq.{space_id}&user_id=eq.{bid}', 'PATCH', dict(banned=True))
            # Use a fresh invite with remaining capacity; bans must not spend it.
            ban_invite = 'ban-' + uuid4().hex
            await request(a, 'invites', 'POST', dict(code=ban_invite, space_id=space_id,
                created_by=aid, max_uses=1, uses=0))
            await b.goto('http://localhost:8080/app', wait_until='domcontentloaded')
            await b.get_by_title('Join / Browse', exact=True).click()
            await b.get_by_role('tab', name='Join with code').click()
            await b.get_by_placeholder('abc12345').fill(ban_invite)
            await b.get_by_role('button', name='Join space', exact=True).click()
            await b.get_by_text('You are banned from this space', exact=True).first.wait_for()
            assert (await request(a, f'invites?code=eq.{ban_invite}&select=uses'))['data'][0]['uses'] == 0
            await b.screenshot(path=str(OUTPUT / 'banned-invite.png'))
            print('PASS: banned invitation attempt does not consume a use')
            await request(a, f'space_members?space_id=eq.{space_id}&user_id=eq.{bid}', 'PATCH', dict(banned=False))
            await request(a, 'user_roles', 'POST', dict(user_id=bid, role='admin'))
            await request(a, 'site_bans', 'POST', dict(user_id=bid, reason='Temporary security regression', banned_by=aid))
            assert (await request(b, f'messages?channel_id=eq.{channel}&select=id'))['data'] == []
            print('PASS: site-banned accounts cannot read channel messages')
            assert (await request(b, 'rpc/has_role', 'POST', dict(_user_id=bid, _role='admin')))['data'] is False
            await request(b, f'site_bans?user_id=eq.{bid}', 'DELETE')
            assert len((await request(a, f'site_bans?user_id=eq.{bid}&select=user_id'))['data']) == 1
            print('PASS: banned administrators cannot remove their own ban')
        finally:
            await request(a, f'site_bans?user_id=eq.{bid}', 'DELETE')
            await request(a, f'user_roles?user_id=eq.{bid}&role=eq.admin', 'DELETE')
            await request(a, f'spaces?id=eq.{space_id}', 'DELETE')
        # Directory discovery and pending DM requests remain intentional.
        name = 'directory_' + uuid4().hex[:12]
        await request(b, f'profiles?id=eq.{bid}', 'PATCH', dict(username=name, display_name=name))
        await a.goto('http://localhost:8080/app', wait_until='domcontentloaded')
        await a.get_by_placeholder('Find or start a chat').fill(name)
        await a.get_by_role('button').filter(has_text=name).click()
        await a.wait_for_url('**/app/dm/*', timeout=30000)
        thread = a.url.rsplit('/', 1)[1]
        assert (await request(a, f'dm_participants?thread_id=eq.{thread}&user_id=eq.{bid}&select=accepted'))['data'][0]['accepted'] is False
        for helper in ('is_dm_participant', 'is_dm_participant_any'):
            assert (await request(b, 'rpc/' + helper, 'POST', dict(_thread=thread, _user=aid)))['data'] is False
            print('PASS: unrelated identity blocked in', helper)
        await a.locator('header').get_by_text(name, exact=True).wait_for()
        await a.screenshot(path=str(OUTPUT / 'pending-dm.png'))
        print('PASS: username discovery opens a named pending request, not an accepted chat')
        await browser.close()


if __name__ == '__main__':
    asyncio.run(main())