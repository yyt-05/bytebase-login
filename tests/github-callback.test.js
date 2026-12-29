import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import handler from '../api/auth/github/callback.js';

function createResponse() {
  return {
    statusCode: 200,
    setHeader() {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function configureOAuth(t) {
  const originalEnv = { ...process.env };
  process.env.VITE_GITHUB_CLIENT_ID = 'test-client';
  process.env.VITE_GITHUB_CLIENT_SECRET = 'test-secret';
  t.after(() => {
    process.env = originalEnv;
    mock.restoreAll();
  });
}

const invalidResponses = [
  ['HTTP failure even with a token', false, { access_token: 'token' }],
  ['GitHub OAuth error', true, { error: 'bad_verification_code', error_description: 'Code expired' }],
  ['missing token', true, {}],
  ['null token', true, { access_token: null }],
  ['non-string token', true, { access_token: 123 }],
  ['empty token', true, { access_token: '' }],
  ['whitespace token', true, { access_token: '   ' }],
];

for (const [name, ok, data] of invalidResponses) {
  test(`rejects ${name} without requesting user data`, async (t) => {
    configureOAuth(t);
    const fetchMock = mock.method(globalThis, 'fetch', async () => ({
      ok,
      json: async () => data,
    }));
    const res = createResponse();

    await handler({ method: 'GET', query: { code: 'test-code' } }, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, 'OAuth token exchange failed');
    assert.equal(res.body.details, data.error_description);
    assert.equal(fetchMock.mock.callCount(), 1);
    assert.equal(fetchMock.mock.calls[0].arguments[0], 'https://github.com/login/oauth/access_token');
  });
}

test('continues fetching user information after a valid token exchange', async (t) => {
  configureOAuth(t);
  const responses = [
    { access_token: 'valid-token' },
    { id: 1, login: 'tester', email: 'public@example.com' },
    [{ primary: true, email: 'primary@example.com' }],
  ];
  const fetchMock = mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => responses.shift(),
  }));
  const res = createResponse();

  await handler({ method: 'GET', query: { code: 'test-code' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.access_token, 'valid-token');
  assert.equal(res.body.user.login, 'tester');
  assert.equal(res.body.user.email, 'primary@example.com');
  assert.equal(fetchMock.mock.callCount(), 3);
  assert.equal(fetchMock.mock.calls[1].arguments[0], 'https://api.github.com/user');
  assert.equal(fetchMock.mock.calls[1].arguments[1].headers.Authorization, 'Bearer valid-token');
});
