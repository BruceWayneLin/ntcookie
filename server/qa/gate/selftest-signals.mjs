// Self-test: a gate stopped from outside (Ctrl-C, kill, a closed terminal) must leave nothing behind.
//   node qa/gate/selftest-signals.mjs            all cases, about three minutes (run from server/, Node 22)
//   node qa/gate/selftest-signals.mjs int-group  one case
// Each case starts `tools/gate.sh --only=smoke` (or tests, or smoke,screens) in a process group of its own, waits for a moment when Chrome is up,
// sends the signal (to the whole group, as Ctrl-C does, or to the gate alone, as kill does) and then FAILS if the gate
// did not say FAIL with the usual exit code, took too long, or left any process it started (Chrome, local API, checks)
// or anything in its TMPDIR (Chrome profiles, Playwright temp folders).
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const gate = resolve(import.meta.dirname, '../../../tools/gate.sh');
const CASES = {
  'int-group': { signal: 'SIGINT', group: true, when: 'chrome', code: 130 }, // Ctrl-C while the first Chrome starts
  'int-checks': { signal: 'SIGINT', group: true, when: 'checks', code: 130 }, // Ctrl-C while qa/*.browser.mjs run their own Chromes
  'int-pid': { signal: 'SIGINT', group: false, when: 'checks', code: 130 }, // kill -INT <gate>
  'int-twice': { signal: 'SIGINT', group: true, when: 'checks', code: 130, twice: true }, // Ctrl-C, Ctrl-C
  'int-tests': { signal: 'SIGINT', group: true, when: 'tests', code: 130, only: 'tests' }, // Ctrl-C during the test suite
  'int-screens': { signal: 'SIGINT', group: false, when: 'screens', code: 130, only: 'smoke,screens' }, // kill -INT while the screens are compared
  'term-pid': { signal: 'SIGTERM', group: false, when: 'checks', code: 143 }, // kill <gate>
  'hup-pid': { signal: 'SIGHUP', group: false, when: 'chrome', code: 129 }, // the terminal closed
  // kill -INT while the checks are too busy to answer (frozen here, as a loaded Mac can starve them): the gate kills a check 3 s after asking
  // it to stop, before its Playwright has closed its Chrome and deleted the profile (12-30: 3 of 6 self-tests left one under a load of 60-90)
  'int-busy': { signal: 'SIGINT', group: false, when: 'check-chrome', code: 130, freeze: true },
};
const pick = process.argv.slice(2); const names = pick.length ? pick : Object.keys(CASES);
const bad = names.filter((n) => !CASES[n]); if (bad.length) { console.log(`FAIL: no case ${bad.join(', ')} (${Object.keys(CASES).join(', ')})`); process.exit(2); }
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const table = () => execFileSync('/bin/ps', ['-axww', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' }).split('\n').filter(Boolean)
  .map((l) => { const m = l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/); return { pid: +m[1], ppid: +m[2], command: m[3] }; });
const alive = (seen) => { const now = new Map(table().map((p) => [p.pid, p.command])); return [...seen].filter(([pid, command]) => now.get(pid) === command); };

async function runCase(name) {
  const c = CASES[name]; const seen = new Map(); let text = '';
  const temp = mkdtempSync(join(tmpdir(), 'gate-selftest-')); // a TMPDIR of its own: Playwright puts Chrome's profile and artifacts there, nobody else does
  const child = spawn('/bin/sh', [gate, `--only=${c.only || 'smoke'}`], { env: { ...process.env, TMPDIR: `${temp}/` }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', (d) => (text += d));
  const exited = new Promise((ok) => child.on('exit', (code, signal) => ok({ code, signal })));
  let done = false; exited.then(() => { done = true; });
  // Everything the gate started, through every level (Chrome sits in a process group of its own, so follow parents, not groups).
  const scan = () => {
    const all = table(); const mine = new Set([child.pid]); let grew = true;
    while (grew) { grew = false; for (const p of all) if (!mine.has(p.pid) && mine.has(p.ppid)) { mine.add(p.pid); grew = true; } }
    for (const p of all) if (mine.has(p.pid) && p.pid !== child.pid) seen.set(p.pid, p.command);
    return all.filter((p) => mine.has(p.pid));
  };
  const ready = (procs) => ({
    chrome: () => procs.some((p) => /Google Chrome/.test(p.command)),
    checks: () => procs.some((p) => /\.browser\.mjs/.test(p.command)),
    tests: () => procs.some((p) => /\.test\.mjs/.test(p.command)),
    screens: () => text.includes('▸ screens') && procs.filter((p) => /Google Chrome/.test(p.command) && !/--type=/.test(p.command)).length >= 2,
    'check-chrome': () => procs.some((p) => /Google Chrome/.test(p.command) && !/--type=/.test(p.command) && checksIn(procs).includes(p.ppid)),
  })[c.when]();
  const checksIn = (procs) => procs.filter((p) => /\.browser\.mjs/.test(p.command)).map((p) => p.pid);
  // up to 10 minutes: a busy Mac (a load of 300) took almost 5 to get to the screens
  const t0 = Date.now(); let fired = 0;
  while (!done && Date.now() - t0 < 600_000) { if (ready(scan())) { fired = Date.now(); break; } await sleep(50); }
  const fails = [];
  if (!fired) { fails.push(done ? 'the gate ended before the moment came' : 'the moment never came'); try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
  else {
    await sleep({ checks: 1500, screens: 3000 }[c.when] || 0); const procs = scan(); // let the checks' Chromes come up too
    if (c.freeze) for (const pid of checksIn(procs)) { try { process.kill(pid, 'SIGSTOP'); } catch {} }
    try { process.kill(c.group ? -child.pid : child.pid, c.signal); } catch {}
    if (c.twice) { await sleep(300); try { process.kill(c.group ? -child.pid : child.pid, c.signal); } catch {} }
    // a watcher keeps recording what the gate still starts while it stops
    const watch = setInterval(() => { if (!done) scan(); }, 100);
    const r = await Promise.race([exited, sleep(30_000).then(() => null)]); clearInterval(watch);
    if (!r) { fails.push('still running 30 s after the signal'); try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
    else {
      if (r.code !== c.code) fails.push(`exit code ${r.code ?? r.signal}, not ${c.code}`);
      if (!text.includes(`FAIL · stopped by ${c.signal}`)) fails.push(`did not print "FAIL · stopped by ${c.signal}"`);
      const took = Date.now() - fired; if (took > 20_000) fails.push(`took ${Math.round(took / 1000)} s to stop`);
    }
  }
  // Chrome's helpers end a moment after Chrome: up to 10 s on a busy Mac
  for (const t1 = Date.now(); Date.now() - t1 < 10_000 && alive(seen).length;) await sleep(200);
  const left = alive(seen);
  for (const [pid, command] of left) fails.push(`left running: ${pid} ${command.slice(0, 160)}`);
  const profiles = [...new Set([...seen.values()].flatMap((cmd) => [...cmd.matchAll(/--user-data-dir=(\S+)/g)].map((m) => m[1])))];
  for (const dir of profiles) if (existsSync(dir)) fails.push(`left the Chrome profile ${dir}`);
  for (const f of readdirSync(temp)) if (!profiles.includes(join(temp, f))) fails.push(`left ${join(temp, f)} in its temp folder`);
  for (const [pid] of left) { try { process.kill(pid, 'SIGKILL'); } catch {} } // tidy up after a failed case
  rmSync(temp, { recursive: true, force: true });
  console.log(`${fails.length ? '✗' : '✓'} ${name}: ${c.signal} to the ${c.group ? 'group' : 'gate'} when ${{ chrome: 'Chrome starts', checks: 'the browser checks run', 'check-chrome': 'the browser checks are too busy to answer', tests: 'the tests run', screens: 'the screens are compared' }[c.when]} · ${seen.size} processes, ${profiles.length} profiles seen`);
  for (const f of fails) console.log(`    ${f}`);
  if (fails.length) console.log(`    gate output: ${text.trim().split('\n').slice(-6).join(' | ').slice(0, 600)}`);
  return fails.length === 0;
}

let ok = true; for (const n of names) ok = (await runCase(n)) && ok;
console.log(ok ? `\nPASS · ${names.length} signal case${names.length > 1 ? 's' : ''}` : '\nFAIL · the gate leaves things behind when stopped');
process.exit(ok ? 0 : 1);
