// Loaded first (node --import) into every process the gate starts: nothing may leave this Mac.
// A connection to any other machine (AWS, LINE, ECPay, the live API …) is refused and written to GATE_NET_LOG.
import net from 'node:net';
import { appendFileSync } from 'node:fs';
const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const isObject = first && typeof first === 'object';
  const isPipe = isObject ? !!first.path : typeof first === 'string' && !/^\d+$/.test(first);
  const host = isObject ? first.host || 'localhost' : typeof args[1] === 'string' ? args[1] : 'localhost';
  if (isPipe || LOCAL.has(host)) return connect.apply(this, args);
  if (process.env.GATE_NET_LOG) appendFileSync(process.env.GATE_NET_LOG, `${host} ← ${process.argv[1] || 'node'}\n`);
  process.nextTick(() => this.destroy(Object.assign(new Error(`gate: connection to ${host} refused, the gate runs offline`), { code: 'ECONNREFUSED' })));
  return this;
};
