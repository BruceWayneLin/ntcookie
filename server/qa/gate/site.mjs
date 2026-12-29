// The site as GitHub Pages would publish it: only files git knows (or is about to), with their exact upper/lower case.
// A page that uses an ignored, forgotten or misspelt file gets a 404 here too, and the gate reports it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp4': 'video/mp4' };

export async function startSite(root, files) {
  const published = new Set(files);
  const srv = createServer(async (q, r) => {
    let name = ''; try { name = decodeURIComponent(q.url.split(/[?#]/)[0]).slice(1) || 'index.html'; } catch { /* not a file name */ }
    const body = published.has(name) ? await readFile(join(root, name)).catch(() => null) : null;
    r.writeHead(body ? 200 : 404, { 'content-type': TYPES[extname(name).toLowerCase()] || 'application/octet-stream' });
    r.end(body || 'not found');
  });
  await new Promise((ok, no) => { srv.once('error', no); srv.listen(0, '127.0.0.1', ok); });
  return { url: `http://127.0.0.1:${srv.address().port}/`, close: () => new Promise((ok) => { srv.close(ok); srv.closeAllConnections(); }) };
}
