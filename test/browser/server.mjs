// A tiny static server for the browser tests. `mounts` maps a URL prefix to another folder.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

export function serve(root, mounts = {}, port = 0) {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    const prefix = Object.keys(mounts).find((p) => path.startsWith(p));
    const base = resolve(prefix ? mounts[prefix] : root);
    let file = normalize(join(base, prefix ? path.slice(prefix.length) : path));
    try {
      if (!file.startsWith(base)) throw new Error('outside');
      if (statSync(file).isDirectory()) file = join(file, 'index.html');
      const size = statSync(file).size;
      const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? '');
      const head = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes' };
      if (range) {
        const from = +range[1], to = range[2] ? +range[2] : size - 1;
        response.writeHead(206, { ...head, 'content-range': `bytes ${from}-${to}/${size}`, 'content-length': to - from + 1 });
        createReadStream(file, { start: from, end: to }).pipe(response);
      } else {
        response.writeHead(200, { ...head, 'content-length': size });
        createReadStream(file).pipe(response);
      }
    } catch { response.writeHead(404); response.end('not found'); }
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done({ server, url: `http://127.0.0.1:${server.address().port}` })));
}
