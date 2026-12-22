import { chromium } from 'playwright-core';
import { resolve, basename } from 'node:path';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  const user = {
    id: crypto.randomUUID(),
    email: 'demo@example.invalid',
    factors: [{ id: crypto.randomUUID(), factor_type: 'totp', status: 'verified' }],
  };
  const token = [
    '{}',
    JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 }),
    'fixture',
  ]
    .map((x) => Buffer.from(x).toString('base64url'))
    .join('.');
  const session = {
    access_token: token,
    refresh_token: crypto.randomUUID(),
    expires_in: 3600,
    token_type: 'bearer',
    user,
  };
  const org = { id: crypto.randomUUID(), name: 'Demo workspace', status: 'active' };
  const app = {
    id: crypto.randomUUID(),
    name: 'Demo Wallet',
    organization_id: org.id,
    package_name: 'example.wallet',
    dd_tracks: [{ display_name: 'internal' }],
  };
  const request = {
    id: crypto.randomUUID(),
    org_id: org.id,
    state: 'PENDING_APPROVAL',
    created_at: new Date().toISOString(),
    requested_by: user.id,
    dd_deployment_revisions: [
      {
        manifest_hash: 'a'.repeat(64),
        dd_approvals: [],
        provider_snapshot: {
          package: app.package_name,
          name: 'Wallet update',
          version: 8,
          mode: 'mock',
          target: 'internal',
          fraction: 1,
          notes: [{ language: 'en-US', text: 'Improved receipt search.' }],
        },
      },
    ],
  };
  let approved = false;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 160));
  });
  let selectedBuild;
  page.on('dialog', (d) => d.accept());
  await page.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      p = url.pathname;
    if (url.hostname === 'localhost' && url.port === '4200') {
      const file = p.includes('.') ? basename(p) : 'index.html';
      return route.fulfill({ path: resolve('apps/web/dist/web/browser', file) });
    }
    const respond = (json) =>
      route.fulfill({
        json,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'GET,POST,OPTIONS',
        },
      });
    if (req.method() === 'OPTIONS') return respond({});
    if (p.endsWith('/token') || p.endsWith('/verify')) return respond(session);
    if (p.endsWith('/user')) return respond(user);
    if (p.endsWith('/challenge')) return respond({ id: crypto.randomUUID() });
    if (p.endsWith('/dd_organizations')) return respond([org]);
    if (p === '/v1/me') return respond({ admin: true, mode: 'mock', userId: user.id });
    if (p === '/v1/apps') return respond([app]);
    if (p === '/v1/builds' && req.method() === 'POST' && req.postDataJSON().action === 'start') {
      selectedBuild = req.postDataJSON();
      return respond({});
    }
    if (p === '/v1/builds' && req.method() === 'POST' && req.postDataJSON().action === 'commits')
      return respond([{ sha: 'a'.repeat(40), title: 'Latest changes' }]);
    if (p === '/v1/builds')
      return respond(
        req.method() === 'GET'
          ? { jobs: [], links: [], agent: { cores: 4, free: 3000000000, disk: 40000000000 } }
          : {
              owner: 'demo',
              connected: true,
              repos: [
                {
                  id: 1,
                  repo: 'demo/wallet',
                  branch: 'main',
                  write: true,
                  ready: true,
                  pkg: app.package_name,
                  status: 'Capacitor',
                  sha: 'a'.repeat(40),
                  title: 'Latest changes',
                },
              ],
            },
      );
    if (p === '/v1/history') return respond([request]);
    if (p.endsWith('/decision')) {
      const b = req.postDataJSON();
      approved = b.verdict === 'approved' && b.hash === 'a'.repeat(64);
      request.state = 'APPROVED';
      return respond({});
    }
    return route.abort();
  });
  page.setDefaultTimeout(7000);
  try {
    await page.goto('http://localhost:4200/');
    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Password').fill(crypto.randomUUID());
    await page.getByText('Sign in', { exact: true }).click();
    await page.getByText('Release dashboard').waitFor();
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const link of [
        'Dashboard',
        'Applications',
        'Deploy',
        'Builds',
        'History',
        'Settings',
        'Setup guide',
        'Approvals',
      ]) {
        await page.locator('nav a').filter({ hasText: link }).click();
        await page.locator('main h1').waitFor();
        await page.waitForTimeout(120);
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          link + ' overflow ' + width,
        );
        if (link === 'Setup guide') {
          await page.getByText('Signing configured', { exact: true }).waitFor();
          await page.getByRole('heading', { name: 'What was tested' }).waitFor();
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            'guide overflow ' + width,
          );
          assert.equal(
            await page
              .getByRole('link', { name: 'Deploy', exact: true })
              .last()
              .getAttribute('href'),
            '/deploy',
          );
        }
        if (link === 'Deploy') {
          await page.getByRole('button', { name: /wallet/i }).click();
          const prepare = page.getByText('Build & request approval');
          await prepare.waitFor();
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            'selected build overflow',
          );
          if (width === 1440) {
            await prepare.click();
            await page.getByText(/Build queued/).waitFor();
            assert.deepEqual(selectedBuild, {
              action: 'start',
              id: 1,
              app: app.id,
              commit: 'a'.repeat(40),
              auto: false,
            });
            await page.getByText('Dismiss').click();
          }
        }
        if (link === 'Dashboard')
          await page.screenshot({ path: 'docs/mock-' + width + '.png', fullPage: true });
      }
    }
    await page.getByLabel('Authenticator code').fill('000000');
    await page.getByText('Approve internal').click();
    await page.getByText(/Decision recorded/).waitFor();
    assert.ok(approved);
    assert.deepEqual(errors, []);
    console.log('Mock login, navigation, responsive widths and approval passed');
  } catch (e) {
    console.log(errors, await page.locator('body').innerText());
    throw e;
  }
} finally {
  await browser.close();
}
