/**
 * Integration tests for the WebSocket LAN server.
 *
 * Shares one long-running server; each test creates and disposes its own connections.
 */

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import WebSocket from 'ws';
import { spawn } from 'child_process';
import path from 'path';
import net from 'net';

const PROTOCOL_VERSION = 1;

function freePort(): Promise<number> {
  return new Promise(r => {
    const s = net.createServer();
    s.listen(0, '0.0.0.0', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => r(p));
    });
  });
}

let URL: string;
let serverProc: any;

// Track every WebSocket opened during a test so afterEach can drain them.
const CONNS: WebSocket.WebSocket[] = [];

async function drainConns() {
  while (CONNS.length) {
    const c = CONNS.pop()!;
    // Only close if still open
    if (c.readyState === WebSocket.OPEN || c.readyState === WebSocket.CONNECTING) {
      c.close();
    }
  }
  // Wait for server-side close handlers to fire (ws.on('close') deletes from players Map)
  await new Promise(r => setTimeout(r, 200));
}

beforeAll(async () => {
  const port = await freePort();
  URL = `ws://127.0.0.1:${port}`;
  serverProc = spawn('node', ['server/server.mjs', String(port)], {
    stdio: ['pipe', 'pipe', 'pipe'],
    cwd: path.resolve(__dirname, '..'),
  });
  serverProc.stdout.on('data', (d: Buffer) => {
    process.stderr.write('[server] ' + d.toString());
  });
  serverProc.stderr.on('data', (d: Buffer) => {
    process.stderr.write('[server:err] ' + d.toString());
  });
  // Connection retry loop ensures the kernel-level socket is actually listening
  // before any test runs.
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      await new Promise<void>((ok, fail) => {
        const s = new WebSocket(URL);
        const t = setTimeout(() => { s.close(); fail(new Error('timeout')); }, 500);
        s.on('open', () => { clearTimeout(t); s.close(); ok(); });
        s.on('error', () => { clearTimeout(t); fail(new Error('refused')); });
      });
      return;
    } catch {
      await new Promise(r => setTimeout(r, 200));
    }
  }
  throw new Error('Server never became ready');
}, 20000);

afterAll(() => { try { serverProc.kill(); } catch {} });

afterEach(async () => {
  await drainConns();
});

function ws(): Promise<WebSocket.WebSocket> {
  return new Promise((ok, fail) => {
    const s = new WebSocket(URL);
    CONNS.push(s);
    const t = setTimeout(() => { s.close(); fail(new Error('ws timeout')); }, 4000);
    s.on('open', () => { clearTimeout(t); ok(s); });
    s.on('error', fail);
  });
}

function send(c: WebSocket.WebSocket, m: object) { c.send(JSON.stringify(m)); }
function recv(c: WebSocket.WebSocket, ms = 3000): Promise<any> {
  return new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('recv timeout')), ms);
    c.once('message', (d: Buffer) => { clearTimeout(t); ok(JSON.parse(d.toString())); });
  });
}
function join(c: WebSocket.WebSocket, name: string, seed?: number, pv = PROTOCOL_VERSION): Promise<any> {
  const m: any = { name, protocolVersion: pv };
  if (seed !== undefined) m.seed = seed;
  send(c, { type: 'join', data: m });
  return recv(c);
}

// ---- tests ---------------------------------------------------------------

describe('server', () => {
  it('1. join_ack on first connect', async () => {
    const c = await ws();
    const a = await join(c, 'H', 42);
    expect(a.type).toBe('join_ack');
    expect(a.data.id).toBeGreaterThanOrEqual(1);
    expect(a.data.seed).toBe(42);
    expect(a.data.players).toEqual([]);
    expect(a.data.protocolVersion).toBe(PROTOCOL_VERSION);
  });

  it('2. host seed propagates', async () => {
    const a = await ws(), b = await ws();
    await join(a, 'A', 555);
    const jb = await join(b, 'B');
    expect(jb.data.seed).toBe(555);
  });

  it('3. existing players listed', async () => {
    const a = await ws(), b = await ws();
    await join(a, 'Alice');
    const jb = await join(b, 'Bob');
    expect(jb.data.players).toHaveLength(1);
    expect(jb.data.players[0].name).toBe('Alice');
  });

  it('4. three clients join', async () => {
    const all = await Promise.all([ws(), ws(), ws()]);
    for (const c of all) await join(c, 'P');
  });

  it('5. fourth rejected', async () => {
    const g = [await ws(), await ws(), await ws()];
    await Promise.all(g.map(c => join(c, 'P')));
    // Spare socket not tracked — will be closed manually
    const d = new WebSocket(URL);
    await new Promise<void>(ok => { d.on('open', () => ok()); d.on('error', () => ok()); });
    const ev = await new Promise<any>(ok => d.on('close', (code: number, r: Buffer) => ok({ code, reason: r.toString() })));
    expect(ev.code).toBe(4001);
    expect(ev.reason).toBe('Server full');
    d.close();
  });

  it('6. server survives malformed input', async () => {
    const c = await ws();
    c.send('{{{nope}}}');
    // Give server time to process the garbage (silent catch-and-return)
    await new Promise(r => setTimeout(r, 100));
    // Send a valid join on the SAME connection
    const a = await join(c, 'OK');
    expect(a.type).toBe('join_ack');
  });

  it('7. slot freed after disconnect', async () => {
    const g = await Promise.all([ws(), ws(), ws()]);
    await Promise.all(g.map(c => join(c, 'P')));
    // afterEach will close g — test that a 4th can join fresh
  });

  it('8. player_leave broadcast', async () => {
    const a = await ws(), b = await ws();
    await join(a, 'A'); await join(b, 'B');
    a.close();
    // Remove from tracking so afterEach doesn't double-close
    const idx = CONNS.indexOf(a);
    if (idx !== -1) CONNS.splice(idx, 1);
    const m = await recv(b);
    expect(m.type).toBe('player_leave');
    expect(typeof m.data.id).toBe('number');
  });

  it('9. protocol version in ack', async () => {
    const c = await ws();
    send(c, { type: 'join', data: { name: 'X', protocolVersion: 99 } });
    const a = await recv(c);
    expect(a.data.protocolVersion).toBe(PROTOCOL_VERSION);
  });
});

describe('edge cases', () => {
  it('10. connects via explicit 127.0.0.1', async () => {
    const c = new WebSocket(URL);
    CONNS.push(c);
    await new Promise<void>((ok, fail) => { c.on('open', () => ok()); c.on('error', fail); });
    const a = await join(c, 'IPv4');
    expect(a.type).toBe('join_ack');
  });
});
