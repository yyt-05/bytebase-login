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

const invalidQueries = [
  ['missing query', undefined, 'Missing authorization code'],
  ['missing code', {}, 'Missing authorization code'],
  ['null code', { code: null }, 'Missing authorization code'],
  ['empty code', { code: '' }, 'Missing authorization code'],
  ['whitespace code', { code: ' \t\n' }, 'Invalid authorization code'],
  ['repeated code parameter', { code: ['first', 'second'] }, 'Invalid authorization code'],
  ['single-element array', { code: ['first'] }, 'Invalid authorization code'],
  ['numeric code', { code: 123 }, 'Invalid authorization code'],
  ['boolean code', { code: false }, 'Invalid authorization code'],
  ['object code', { code: {} }, 'Invalid authorization code'],
];

for (const [name, query, expectedError] of invalidQueries) {
  test(`rejects ${name} before contacting GitHub`, async (t) => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => {
      throw new Error('Invalid codes must not trigger network requests');
    });
    t.after(() => fetchMock.mock.restore());
    const res = createResponse();

    await handler({ method: 'GET', query }, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, expectedError);
    assert.equal(fetchMock.mock.callCount(), 0);
  });
}

test('passes a valid authorization code unchanged to GitHub', async (t) => {
  const keys = ['VITE_GITHUB_CLIENT_ID', 'VITE_GITHUB_CLIENT_SECRET'];
  const originals = keys.map(key => process.env[key]);
  process.env.VITE_GITHUB_CLIENT_ID = 'test-client';
  process.env.VITE_GITHUB_CLIENT_SECRET = 'test-secret';
  t.after(() => {
    keys.forEach((key, index) => {
      if (originals[index] === undefined) delete process.env[key];
      else process.env[key] = originals[index];
    });
  });
  const fetchMock = mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => ({ error: 'bad_verification_code' }),
  }));
  t.after(() => fetchMock.mock.restore());
  const res = createResponse();

  await handler({ method: 'GET', query: { code: 'valid-code' } }, res);

  assert.equal(fetchMock.mock.callCount(), 1);
  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, 'https://github.com/login/oauth/access_token');
  assert.equal(JSON.parse(options.body).code, 'valid-code');
  assert.equal(res.body.error, 'OAuth token exchange failed');
});
