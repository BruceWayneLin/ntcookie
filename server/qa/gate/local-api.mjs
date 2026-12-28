// The real Lambda code (server/index.mjs of any checkout) on https://localhost, answering like its Function URL.
//   node local-api.mjs <site root> <key.pem> <cert.pem>      prints {"port":…} once it is up. Database: AWS_ENDPOINT_URL_DYNAMODB.
// The gate's Chrome is told that every host name on the internet is this server (see browser.mjs), so the site's own,
// unchanged pages talk to it: the live API's name gets the Lambda code, LINE's and Google's get the stand-ins below.
import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [, , rootArg, keyFile, certFile] = process.argv;
const root = resolve(rootArg);
const srv = createServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const { port } = srv.address();
process.env.API_URL = `https://localhost:${port}`; // index.mjs reads it once, when it loads
const { handler } = await import(pathToFileURL(join(root, 'server/index.mjs')).href);
const liveApi = new URL(/api:\s*'([^']+)'/.exec(readFileSync(join(root, 'js/config.js'), 'utf8'))[1]).hostname;

// A customer in an ordinary browser: LINE's SDK loads and nobody is logged in. Fonts: the Mac's own.
const STAND_INS = {
  'static.line-scdn.net': ['text/javascript', 'window.liff={init:async()=>{},ready:Promise.resolve(),isInClient:()=>false,isLoggedIn:()=>false,getOS:()=>"web",getAccessToken:()=>null,getIDToken:()=>null,login(){},logout(){},closeWindow(){},openWindow(){},isApiAvailable:()=>false};'],
  'fonts.googleapis.com': ['text/css', ''],
  'fonts.gstatic.com': ['text/css', ''],
};
// What the live Function URL lets a browser send. Keep in step with its CORS settings on AWS:
// a page that starts sending another header or method works here only after it is allowed there.
const METHODS = 'GET,POST,PUT,PATCH,DELETE';
const HEADERS = 'content-type,authorization,x-dev-user,x-dev-key,x-ntc-diag';
const isText = (type) => /json|text|javascript|xml|urlencoded/.test(type || 'text');

srv.on('request', async (q, r) => {
  const host = (q.headers.host || '').replace(/:\d+$/, '');
  if (STAND_INS[host]) { r.writeHead(200, { 'content-type': STAND_INS[host][0], 'access-control-allow-origin': '*' }); return r.end(STAND_INS[host][1]); }
  if (host !== 'localhost' && host !== liveApi) { r.writeHead(404); return r.end(); } // a page that asks another host shows up as a 404 in its console
  const cors = q.headers.origin ? { 'access-control-allow-origin': q.headers.origin, vary: 'Origin' } : {};
  if (q.method === 'OPTIONS' && q.headers['access-control-request-method']) {
    r.writeHead(200, { ...cors, 'access-control-allow-methods': METHODS, 'access-control-allow-headers': HEADERS, 'access-control-max-age': '3600' }); return r.end();
  }
  try {
    const parts = []; for await (const p of q) parts.push(p); const raw = Buffer.concat(parts);
    const u = new URL(q.url, 'http://local'); const text = isText(q.headers['content-type']);
    const a = await handler({
      version: '2.0', rawPath: u.pathname, rawQueryString: u.search.slice(1), headers: q.headers,
      queryStringParameters: u.search ? Object.fromEntries(u.searchParams) : undefined,
      body: raw.length ? raw.toString(text ? 'utf8' : 'base64') : undefined, isBase64Encoded: raw.length ? !text : false,
      requestContext: { http: { method: q.method, path: u.pathname, sourceIp: '127.0.0.1', userAgent: q.headers['user-agent'] } },
    });
    if ((a.statusCode || 200) >= 500) console.error(`server error: ${a.statusCode} for ${q.method} ${u.pathname}: ${String(a.body ?? '').slice(0, 200)}`); // index.mjs answers its own crashes with a 500
    r.writeHead(a.statusCode || 200, { ...a.headers, ...cors });
    r.end(a.isBase64Encoded ? Buffer.from(a.body, 'base64') : a.body ?? '');
  } catch (e) { console.error('lambda crashed:', e); r.writeHead(502, cors); r.end('Internal Server Error'); }
});
console.log(JSON.stringify({ port }));
