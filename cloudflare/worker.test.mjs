import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorker, parseRange } from './worker.mjs';
import redirect from './redirect.mjs';

const asset = { key: 'digest/model.part0', sha256: 'abc', bytes: 10, contentType: 'application/octet-stream' };
const worker = createWorker({ '/neural/models/model.part0': asset });
const requests = [];
const env = {
  ASSETS: { fetch: async request => {
    requests.push(new URL(request.url).pathname);
    return new Response('page', { headers: { 'Content-Type': 'text/html' } });
  } },
  LARGE_ASSETS: {
    head: async () => ({ size: 10 }),
    get: async (_key, options) => {
      const { offset = 0, length = 10 } = options?.range ?? {};
      return { size: 10, body: '0123456789'.slice(offset, offset + length) };
    },
  },
};

test('directory fallback keeps studio isolation and resolves preview indexes', async () => {
  for (const prefix of ['', '/next', '/test']) {
    const response = await worker.fetch(new Request(`https://example.com${prefix}/?test=1`), env);
    assert.equal(requests.at(-1), `${prefix}/index.html`);
    assert.equal(response.headers.get('Cross-Origin-Opener-Policy'), 'same-origin');
    assert.equal(response.headers.get('Cross-Origin-Embedder-Policy'), 'require-corp');
  }
});

test('embed fallback permits cross-origin embedding while requiring CORP', async () => {
  const response = await worker.fetch(new Request('https://example.com/embed.html'), env);
  assert.equal(response.headers.get('Cross-Origin-Resource-Policy'), 'cross-origin');
  assert.equal(response.headers.get('Cross-Origin-Embedder-Policy'), 'require-corp');
  assert.equal(response.headers.has('Cross-Origin-Opener-Policy'), false);
});

test('canonical redirect preserves path and query', async () => {
  const response = await worker.fetch(new Request('https://www.magna-urbis.org/next/embed.html?preview=1'), env);
  assert.equal(response.headers.get('Location'), 'https://magna-urbis.org/next/embed.html?preview=1');
  const www = redirect.fetch(new Request('https://www.magna-urbis.org/next/embed.html?preview=1'));
  assert.equal(www.status, 301);
  assert.equal(www.headers.get('Location'), 'https://magna-urbis.org/next/embed.html?preview=1');
});

test('R2 responds to GET, HEAD and cache validation with consistent metadata', async () => {
  const url = 'https://example.com/neural/models/model.part0';
  const response = await worker.fetch(new Request(url), env);
  assert.equal(await response.text(), '0123456789');
  assert.equal(response.headers.get('Content-Length'), '10');
  assert.equal(response.headers.get('ETag'), '"abc"');
  const head = await worker.fetch(new Request(url, { method: 'HEAD' }), env);
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('Content-Length'), '10');
  const cached = await worker.fetch(new Request(url, { headers: { 'If-None-Match': 'W/"abc"' } }), env);
  assert.equal(cached.status, 304);
  assert.equal(await cached.text(), '');
});

test('R2 byte ranges and unsatisfiable ranges use HTTP range semantics', async () => {
  const url = 'https://example.com/neural/models/model.part0';
  for (const [range, text, contentRange] of [['bytes=2-5', '2345', 'bytes 2-5/10'], ['bytes=-3', '789', 'bytes 7-9/10']]) {
    const response = await worker.fetch(new Request(url, { headers: { Range: range } }), env);
    assert.equal(response.status, 206);
    assert.equal(await response.text(), text);
    assert.equal(response.headers.get('Content-Range'), contentRange);
  }
  assert.equal(parseRange('bytes=-0', 10), null);
  const invalid = await worker.fetch(new Request(url, { headers: { Range: 'bytes=20-' } }), env);
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('Content-Range'), 'bytes */10');
  const changed = await worker.fetch(new Request(url, { headers: { Range: 'bytes=2-3', 'If-Range': '"old"' } }), env);
  assert.equal(changed.status, 200);
  assert.equal(await changed.text(), '0123456789');
});

test('missing objects fail without caching an error', async () => {
  const response = await worker.fetch(new Request('https://example.com/neural/models/model.part0'), {
    ...env, LARGE_ASSETS: { get: async () => null },
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});
