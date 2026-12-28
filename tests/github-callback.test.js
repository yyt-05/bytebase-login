import assert from 'node:assert/strict';
import { test } from 'node:test';
import handler from '../api/auth/github/callback.js';

const user = {
  id: 1,
  login: 'octocat',
  name: 'Octocat',
  email: 'public@example.com',
  avatar_url: 'https://github.com/octocat.png',
  html_url: 'https://github.com/octocat',
};

const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

async function callHandler(t, emailResponse, publicEmail = user.email) {
  const originalEnv = { ...process.env };
  process.env.VITE_GITHUB_CLIENT_ID = 'test-client';
  process.env.VITE_GITHUB_CLIENT_SECRET = 'test-secret';
  t.after(() => { process.env = originalEnv; });

  const responses = [
    jsonResponse({ access_token: 'test-token' }),
    jsonResponse({ ...user, email: publicEmail }),
    emailResponse,
  ];
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response;
  });
  const res = {
    setHeader() {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler({ method: 'GET', query: { code: 'test-code' } }, res);
  assert.equal(fetchMock.mock.callCount(), 3);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.access_token, 'test-token');
  assert.equal(res.body.user.login, user.login);
  return res.body.user;
}

test('uses the primary email returned by GitHub', async (t) => {
  const result = await callHandler(t, jsonResponse([
    { email: 'secondary@example.com', primary: false },
    { email: 'primary@example.com', primary: true },
  ]));
  assert.equal(result.email, 'primary@example.com');
});

const fallbacks = [
  ['permission denied', () => jsonResponse({ message: 'Forbidden' }, 403)],
  ['server error', () => jsonResponse({ message: 'Unavailable' }, 503)],
  ['unexpected JSON object', () => jsonResponse({ message: 'Unexpected' })],
  ['null JSON response', () => jsonResponse(null)],
  ['invalid JSON', () => new Response('not JSON')],
  ['network failure', () => new Error('Network unavailable')],
  ['no primary email', () => jsonResponse([{ email: 'other@example.com', primary: false }])],
  ['empty email list', () => jsonResponse([])],
  ['null email entry', () => jsonResponse([null])],
];

for (const [name, response] of fallbacks) {
  test(`preserves the public email on ${name}`, async (t) => {
    const result = await callHandler(t, response());
    assert.equal(result.email, user.email);
  });
}

test('allows login without a public email when email lookup fails', async (t) => {
  const result = await callHandler(t, jsonResponse({ message: 'Forbidden' }, 403), null);
  assert.equal(result.email, null);
});
