import largeAssets from './large-assets.json' with { type: 'json' };

export function isolationHeaders(headers, path) {
  const embed = /^(?:\/(?:next|test))?\/embed\.html$/.test(path);
  const studio = /^(?:\/(?:next|test))?\/(?:index\.html|v2\.html)$/.test(path);
  const script = /^(?:\/(?:next|test))?\/assets\/.*\.js$/.test(path);
  if (embed || studio || script) headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  if (embed) headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  if (studio) headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  return headers;
}

export function parseRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value ?? '');
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end && start < size
    ? { offset: start, length: end - start + 1 } : null;
}

export async function serveR2(request, env, asset) {
  const etag = `"${asset.sha256}"`;
  const headers = new Headers({
    'Content-Type': asset.contentType,
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'ETag': etag,
    'Accept-Ranges': 'bytes',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Access-Control-Allow-Origin': '*',
  });
  const condition = request.headers.get('If-None-Match');
  if (condition?.split(',').some(value => ['*', etag, `W/${etag}`].includes(value.trim()))) {
    return new Response(null, { status: 304, headers });
  }
  const rangeValue = request.method === 'GET' && request.headers.get('Range');
  const ifRange = request.headers.get('If-Range');
  const rangeRequested = rangeValue && (!ifRange || ifRange === etag);
  const range = rangeRequested ? parseRange(rangeValue, asset.bytes) : null;
  if (rangeRequested && !range) {
    headers.set('Content-Range', `bytes */${asset.bytes}`);
    return new Response(null, { status: 416, headers });
  }
  const object = request.method === 'HEAD'
    ? await env.LARGE_ASSETS.head(asset.key)
    : await env.LARGE_ASSETS.get(asset.key, range ? { range } : undefined);
  if (!object) return new Response('File unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  if (object.size !== asset.bytes) return new Response('File integrity error', { status: 503 });
  headers.set('Content-Length', String(range ? range.length : asset.bytes));
  if (range) headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${asset.bytes}`);
  return new Response(request.method === 'HEAD' ? null : object.body, { status: range ? 206 : 200, headers });
}

export function createWorker(manifest) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (url.hostname === 'www.magna-urbis.org') {
        url.hostname = 'magna-urbis.org';
        return Response.redirect(url, 308);
      }
      if (!['GET', 'HEAD'].includes(request.method)) {
        return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
      }
      if (Object.hasOwn(manifest, url.pathname)) return serveR2(request, env, manifest[url.pathname]);
      if (['/v2', '/next', '/test'].includes(url.pathname)) {
        url.pathname += '/';
        return Response.redirect(url, 308);
      }
      if (url.pathname.endsWith('/')) url.pathname += 'index.html';
      const response = await env.ASSETS.fetch(new Request(url, request));
      const headers = new Headers(response.headers);
      isolationHeaders(headers, url.pathname);
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    },
  };
}

export default createWorker(largeAssets);
