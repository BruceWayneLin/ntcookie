// The gate. Start it with tools/gate.sh (right Node version, packages, offline); options are listed there.
// Everything runs on this Mac and stays on it: the real server/index.mjs on a local database, the real pages in Chrome.
import { spawn, execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { constants as osConstants, tmpdir } from 'node:os';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { createTable, startDb } from './local-db.mjs';
import { startSite } from './site.mjs';
import { CHROME, Console, chromeFlags, openChrome } from './browser.mjs';
import { ECPAY_TEST, openForBusiness, smoke } from './smoke.mjs';
import { compareScreens } from './screens.mjs';

const root = resolve(import.meta.dirname, '../../..'); const server = join(root, 'server'); const out = join(server, '.gate');
const option = (name) => process.argv.slice(2).find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const unknown = process.argv.slice(2).filter((a) => !/^--(base|expect|only)=./.test(a));
if (unknown.length) { console.log(`FAIL: unknown option ${unknown.join(' ')} (see tools/gate.sh)`); process.exit(2); }
const PARTS = ['tests', 'smoke', 'screens']; const only = option('only')?.split(',') || PARTS;
const wrongPart = only.filter((x) => !PARTS.includes(x));
if (wrongPart.length) { console.log(`FAIL: --only takes ${PARTS.join(', ')}, not ${wrongPart.join(', ')}`); process.exit(2); }
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });

const TABLE = 'ntcookie-qa'; const DEV_KEY = 'gate'; const started = Date.now();
const problems = []; const stops = []; const chromes = []; let cleaning; let stopped;
const fail = (stage, text) => { problems.push(`${stage}: ${text}`); console.log(`  ✗ ${text}`); };
const seconds = (since) => `${Math.round((Date.now() - since) / 1000)}s`;

rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, 'logs'), { recursive: true });
const netLog = join(out, 'logs/outside-connections.log'); writeFileSync(netLog, '');
// Chrome's profiles and Playwright's temp folders, the gate's and its checks', all go into one folder of the gate's own. On a busy Mac a check can be
// killed (3 s after it was asked to stop) before its Playwright has closed its Chrome and deleted the profile: the cleanup ends whatever still uses
// this folder, and the exit deletes it.
const temp = mkdtempSync(join(tmpdir(), 'ntc-gate-')); process.env.TMPDIR = temp;
process.on('exit', () => { try { rmSync(temp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* nothing more to do while exiting */ } });
const key = join(out, 'key.pem'); const cert = join(out, 'cert.pem');
execFileSync('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', key, '-out', cert, '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore' });

// A child process sees this and nothing else: no AWS profile, no live key, no way out.
const cleanEnv = (extra = {}) => ({
  PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, LANG: 'en_US.UTF-8', TZ: 'Asia/Taipei',
  AWS_REGION: 'ap-northeast-1', AWS_ACCESS_KEY_ID: 'local', AWS_SECRET_ACCESS_KEY: 'local', AWS_CONFIG_FILE: '/dev/null', AWS_SHARED_CREDENTIALS_FILE: '/dev/null',
  TABLE, GATE_NET_LOG: netLog, NODE_EXTRA_CA_CERTS: cert, NODE_OPTIONS: `--import ${JSON.stringify(join(import.meta.dirname, 'offline.mjs'))}`, ...extra,
});
// Each check runs in its own process group, so a timeout or a stopped gate also ends what it started (node --test, Chrome).
// TERM first, so a check's Playwright closes the Chrome it started (that Chrome is in a group of its own); KILL 3 s later.
const running = new Set();
const signalGroup = (child, signal) => { try { process.kill(-child.pid, signal); } catch { /* already gone */ } };
const killGroup = (child) => { signalGroup(child, 'SIGTERM'); setTimeout(() => signalGroup(child, 'SIGKILL'), 3000).unref(); };
function run(args, { env, name, timeout = 180_000 }) {
  if (cleaning) return Promise.resolve({ code: 1, text: 'not started: the gate is stopping' });
  return new Promise((ok) => {
    const child = spawn(process.execPath, args, { cwd: server, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true }); let text = ''; running.add(child);
    const timer = setTimeout(() => { text += `\nstopped after ${timeout / 1000}s`; killGroup(child); }, timeout);
    for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', (d) => (text += d));
    child.on('close', (code, signal) => {
      clearTimeout(timer); killGroup(child); running.delete(child); if (signal) text += `\nkilled by ${signal}`;
      writeFileSync(join(out, 'logs', `${name}.log`), text); ok({ code: code === 0 ? 0 : code || 1, text }); // killed (no exit code) is a failure
    });
  });
}

// A fresh shop: empty database, the design's products, the cookies, one admin (QA店長) and the local API in front of it.
async function openShop(name, env) {
  const db = await startDb(); stops.push(db.close); await createTable(db.url, TABLE);
  const shop = { db: db.url, name, apis: [], env: (extra) => cleanEnv({ AWS_ENDPOINT_URL_DYNAMODB: db.url, ...extra }) };
  shop.startApi = (siteRoot, label = name) => new Promise((ok, no) => {
    if (cleaning) return no(new Error('not started: the gate is stopping'));
    const child = spawn(process.execPath, [join(import.meta.dirname, 'local-api.mjs'), siteRoot, key, cert], { cwd: server, stdio: ['ignore', 'pipe', 'pipe'], env: shop.env({
      DEV_KEY, SITE_URL: 'https://brucewaynelin.github.io/ntcookie/', ...env, ...ECPAY_TEST }) });
    const api = { label, errors: '' }; shop.apis.push(api);
    child.stderr.setEncoding('utf8').on('data', (d) => { api.errors += d; });
    child.stdout.once('data', (d) => { api.port = JSON.parse(d).port; api.url = `https://localhost:${api.port}`; ok(api); });
    child.once('exit', (code) => no(new Error(`the local API stopped (${code}): ${api.errors}`)));
    stops.push(() => new Promise((done) => { if (child.exitCode !== null) return done(); child.once('exit', done); child.kill(); }));
  });
  const api = await shop.startApi(root); shop.api = api;
  const tool = async (args) => { const r = await run(args, { env: shop.env(), name: `${name}-${args[0].replace(/\W+/g, '-')}` }); if (r.code) throw new Error(`${args.join(' ')} failed: ${r.text.trim().slice(-400)}`); };
  const visit = await run(['-e', `fetch(${JSON.stringify(api.url + '/catalog')}).then((r) => process.exit(r.ok ? 0 : 1))`], { env: shop.env(), name: `${name}-first-visit` }); // the first visit writes the default settings
  if (visit.code) throw new Error(`the local API does not answer: ${visit.text.slice(-400)} ${api.errors.slice(-400)}`);
  for (const args of [['qa/reset.mjs', TABLE], ['seed.mjs', TABLE], ['seed-cookies.mjs', TABLE]]) await tool(args);
  return shop;
}
const crashes = (stage, shop) => { for (const a of shop.apis) for (const line of a.errors.split('\n').filter((l) => /lambda crashed|server error/.test(l))) fail(stage, `${a.label} API: ${line.slice(0, 300)}`); };

// 1 ── the test suite. Every qa/*.test.mjs runs: the ones that talk to an API over HTTP get its address, the rest go through node --test.
async function tests() {
  const since = Date.now(); console.log('▸ tests');
  const shop = await openShop('tests', { ALLOW_PASSCODE: '1', OWNER_PHONE: '0900123456', OWNER_LINE_IDS: 'Uqa-boss', SITE_URL: 'http://127.0.0.1:8765/', SITE_ORIGINS: 'http://127.0.0.1:8765' }); // what api.test.mjs expects of a QA stage
  const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ endpoint: shop.db, region: 'ap-northeast-1', credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }));
  const invite = (await doc.send(new GetCommand({ TableName: TABLE, Key: { pk: 'SETTINGS', sk: 'main' } }))).Item.adminInvite; doc.destroy();
  const overHttp = { 'api.test.mjs': [shop.api.url, DEV_KEY, invite], 'series.test.mjs': [shop.api.url, DEV_KEY], 'trash.test.mjs': [shop.api.url, DEV_KEY], 'stats.test.mjs': [shop.api.url, DEV_KEY] };
  const files = readdirSync(join(server, 'qa')).filter((f) => f.endsWith('.test.mjs'));
  const order = [...Object.keys(overHttp), ...files.filter((f) => !overHttp[f])]; // api first: it wants the freshly seeded shop
  for (const f of order) {
    const r = await run(overHttp[f] ? [`qa/${f}`, ...overHttp[f]] : ['--test', '--test-reporter=spec', `qa/${f}`], { env: shop.env(), name: f });
    if (r.code) { fail('tests', `${f} (server/.gate/logs/${f}.log)`); for (const l of r.text.split('\n').filter((x) => /✗|✖|FAIL|not ok|Error/.test(x)).slice(0, 8)) console.log(`      ${l.trim().slice(0, 200)}`); }
    else console.log(`  ✓ ${f}`);
  }
  const uncovered = readdirSync(join(server, 'qa')).filter((f) => f.endsWith('.mjs') && !/\.(test|browser)\.mjs$/.test(f) && f !== 'reset.mjs');
  if (uncovered.length) fail('tests', `the gate does not know how to run qa/${uncovered.join(', qa/')}: name it *.test.mjs or *.browser.mjs`);
  crashes('tests', shop); console.log(`  ${seconds(since)}`);
}

// qa/*.browser.mjs as they are, with the same locked-in Chrome.
async function ownChecks(browser, site, shop) {
  const wrapper = join(out, 'chrome'); const quote = (s) => `'${s.replaceAll("'", "'\\''")}'`;
  writeFileSync(wrapper, `#!/bin/sh\nexec ${quote(CHROME)} "$@" ${chromeFlags(shop.api.port).map(quote).join(' ')}\n`); chmodSync(wrapper, 0o755);
  const whiteLogo = join(out, 'white-logo.png'); const page = await browser.newPage(); // logo.browser.mjs wants a logo on a white background
  await page.setContent(`<body style="margin:0;background:#fff"><img style="margin:40px" src="${site.url}assets/v2/brand/nt-cookie-logo.webp">`); await page.waitForLoadState('networkidle'); await page.screenshot({ path: whiteLogo }); await page.close();
  const args = { 'logo.browser.mjs': [whiteLogo] };
  await Promise.all(readdirSync(join(server, 'qa')).filter((x) => x.endsWith('.browser.mjs')).map(async (f) => {
    const r = await run([`qa/${f}`, ...(args[f] || [site.url])], { env: shop.env({ CHROME_PATH: wrapper, PLAYWRIGHT_MODULE: 'playwright-core' }), name: f });
    if (r.code) fail('browser', `${f}: ${(r.text.split('\n').find((l) => /Error|FAIL/.test(l)) || 'failed').trim().slice(0, 300)} (server/.gate/logs/${f}.log)`); else console.log(`  ✓ ${f}`);
  }));
}

// 2 + 3 ── the real pages in Chrome: the browser checks already in qa/, the core loop, then every screen against the release.
async function pages() {
  const files = git('ls-files', '-z', '-c', '-o', '--exclude-standard').split('\0').filter(Boolean);
  const site = await startSite(root, files); stops.push(site.close);
  const extra = git('ls-files', '-z', '-o', '--exclude-standard').split('\0').filter(Boolean);
  if (extra.length) console.log(`  note: not in git yet, commit them with the change: ${extra.slice(0, 12).join(', ')}${extra.length > 12 ? ` … (${extra.length})` : ''}`);
  const shop = await openShop('shop', { SITE_ORIGINS: `https://brucewaynelin.github.io,${site.url.slice(0, -1)}` });
  const seen = new Console(); const browser = await openChrome(shop.api.port); chromes.push(browser);
  await openForBusiness({ browser, api: shop.api.url, devKey: DEV_KEY });

  let since = Date.now(); console.log('▸ core loop and browser checks');
  const ok = (what, good, got) => { if (good) console.log(`  ✓ ${what}`); else fail('smoke', `${what}${got === undefined ? '' : `: ${typeof got === 'string' ? got : JSON.stringify(got)}`.slice(0, 400)}`); };
  const loop = smoke({ browser, site: site.url, api: shop.api.url, devKey: DEV_KEY, seen, ok, shots: out }) // always: it also leaves the orders and the basket the screens show
    .catch((e) => { fail('smoke', `stopped ${e.message.split('\n').slice(0, 4).join(' | ')} (server/.gate/smoke-stopped.png)`); });
  const checks = only.includes('smoke') ? ownChecks(browser, site, shop).catch((e) => fail('browser', `the browser checks stopped: ${e.message.split('\n')[0]}`)) : null;
  const kept = await loop; await checks;
  for (const x of seen.list) fail('console', x.text.slice(0, 300));
  console.log(`  ${seconds(since)}`);

  if (only.includes('screens') && !kept) fail('screens', 'not compared: they show the order of the core loop, which did not finish');
  else if (only.includes('screens')) {
    since = Date.now(); const ref = option('base') || 'origin/main'; const base = git('merge-base', 'HEAD', ref).trim();
    console.log(`▸ screens against ${ref} (${base.slice(0, 7)})`);
    const baseRoot = join(server, '.gate/base'); mkdirSync(baseRoot); // inside server/, so the release's server code finds node_modules
    execFileSync('/bin/sh', ['-c', 'git -C "$1" archive "$2" | tar -x -C "$3"', 'sh', root, base, baseRoot]);
    const before = await startSite(baseRoot, git('ls-tree', '-r', '-z', '--name-only', base).split('\0').filter(Boolean)); stops.push(before.close);
    const beforeApi = await shop.startApi(baseRoot, 'release'); const beforeBrowser = await openChrome(beforeApi.port); chromes.push(beforeBrowser);
    // A fresh Chrome on this side too: the smoke's Chrome has the logo decoded at full size (logo.browser.mjs) and draws it scaled down a little differently.
    const afterBrowser = await openChrome(shop.api.port); chromes.push(afterBrowser);
    const screens = new Console(); const expected = (option('expect') || '').split(',').filter(Boolean);
    const r = await compareScreens({ before: { browser: beforeBrowser, open: () => openChrome(beforeApi.port), site: before.url }, after: { browser: afterBrowser, open: () => openChrome(shop.api.port), site: site.url, seen: screens }, devKey: DEV_KEY, kept, pages: files.filter((f) => /^[^/]+\.html$/.test(f)), dir: join(out, 'screens'), stopping: () => Boolean(cleaning) });
    for (const s of r) {
      if (s.error) fail('screens', `${s.name}: ${s.error}`);
      else if (s.changed && expected.includes(s.name)) console.log(`  ✓ ${s.name} changed, as expected`);
      else if (s.changed) fail('screens', `${s.name} looks different: ${s.changed}  → server/.gate/screens/${s.name}.{before,after,diff}.png`);
    }
    const wrong = expected.filter((n) => !r.some((s) => s.name === n)); if (wrong.length) fail('screens', `--expect names no screen: ${wrong.join(', ')}`);
    const still = expected.filter((n) => r.some((s) => s.name === n && !s.changed && !s.error)); if (still.length) fail('screens', `--expect=${still.join(',')} but it did not change`);
    console.log(`  ${r.filter((s) => !s.changed && !s.error).length} of ${r.length} screens the same as the release`);
    for (const x of screens.list) fail('console', x.text.slice(0, 300));
    console.log(`  ${seconds(since)}`);
  }
  crashes('console', shop);
}

// Stopped from outside (Ctrl-C, kill): close everything it started, then FAIL.
// one cleanup, whoever asks first: the end of the run and a signal wait for the same one (`cleaning` is declared at the top)
const cleanup = () => (cleaning ||= (async () => {
  for (const c of running) killGroup(c);
  const capped = (stop) => Promise.race([Promise.resolve().then(stop).catch(() => {}), new Promise((ok) => setTimeout(ok, 5000))]);
  // the Chromes all at once: on a busy Mac each can take the whole 5 s, and one after another they took longer than a Ctrl-C should
  await Promise.all(chromes.splice(0).map((b) => capped(() => b.close())));
  for (const stop of stops.splice(0).reverse()) await capped(stop); // then the rest in order: an API stops before its database (closed under it, the database throws)
  for (let i = 0; i < 30 && running.size; i++) await new Promise((ok) => setTimeout(ok, 100)); // up to 3 s for the checks to end, then KILL
  for (const c of running) signalGroup(c, 'SIGKILL');
  for (const line of execFileSync('/bin/ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' }).split('\n')) { // a killed check's Chrome
    if (line.includes(`${temp}/`)) try { process.kill(+line.trim().split(' ')[0], 'SIGKILL'); } catch { /* already gone */ }
  }
})());
// `on`, not `once`: a second Ctrl-C must not kill the gate before it has closed what it started. Exit 128 + the signal's number, as a shell does.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { if (stopped) return; stopped = signal; console.log(`\nFAIL · stopped by ${signal}`); cleanup().finally(() => process.exit(128 + osConstants.signals[signal])); });
let stage = 'tests';
try {
  if (only.includes('tests')) await tests();
  stage = 'pages';
  if (!cleaning && (only.includes('smoke') || only.includes('screens'))) await pages();
} catch (e) { fail(stage, `the gate itself stopped: ${e.stack || e}`); }
finally { await cleanup(); if (stopped) await new Promise(() => {}); } // the signal handler says FAIL and exits
// Refused either way. ECPay's test desk is part of the shop's work (a card order is looked up there); anything else is news.
const outside = [...new Set(readFileSync(netLog, 'utf8').split('\n').filter((l) => l && !/^(payment|vendor)-stage\.ecpay\.com\.tw ← .*local-api\.mjs$/.test(l)))];
for (const line of outside) fail('offline', `tried to reach ${line}`);
for (const f of ['key.pem', 'cert.pem', 'chrome', 'base']) if (existsSync(join(out, f))) rmSync(join(out, f), { recursive: true, force: true });

const partial = new Set(only).size < PARTS.length ? ` (only ${only.join(', ')}: not a full gate)` : '';
if (problems.length) { console.log(`\nFAIL${partial} · ${problems.length} problem${problems.length > 1 ? 's' : ''} · ${seconds(started)}`); for (const p of problems) console.log(`  ✗ ${p}`); }
else console.log(`\nPASS${partial} · ${seconds(started)}`);
process.exit(problems.length ? 1 : 0);
