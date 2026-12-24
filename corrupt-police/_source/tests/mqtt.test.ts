/** 진짜 MQTT 중계 서버(aedes)와 웹소켓으로 주고받는다 */
import { Aedes } from 'aedes';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWebSocketStream, WebSocketServer, type WebSocket as Socket } from 'ws';
import { MqttConnection, type MqttOptions } from '../net/mqtt.ts';
import { Channel, relaysFrom, PUBLIC_RELAYS } from '../net/relays.ts';
import { sleep, until } from './net.ts';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const f of cleanup.splice(0).reverse()) await f();
  vi.unstubAllGlobals();
});

const portOf = (s: Server) => (s.address() as AddressInfo).port;
const listen = (s: Server, port = 0) => new Promise<void>((r) => s.listen(port, '127.0.0.1', () => r()));

async function broker(opt: { port?: number; password?: string } = {}) {
  const aedes = await Aedes.createBroker();
  if (opt.password) aedes.authenticate = (_c, user, pass, done) => done(null, user === 'public' && pass?.toString() === opt.password);
  const http = createServer();
  const ws = new WebSocketServer({ server: http, handleProtocols: (p) => (p.has('mqtt') ? 'mqtt' : false) });
  const sockets = new Set<Socket>();
  ws.on('connection', (socket, req) => {
    sockets.add(socket);
    aedes.handle(createWebSocketStream(socket), req);
  });
  await listen(http, opt.port);
  const stop = async () => {
    for (const s of sockets) s.terminate();
    await new Promise<void>((r) => aedes.close(() => r()));
    ws.close();
    await new Promise<void>((r) => http.close(() => r()));
  };
  return { url: `ws://127.0.0.1:${portOf(http)}`, port: portOf(http), stop, aedes };
}

function connectTo(url: string, topics: string[], extra: Partial<MqttOptions> = {}) {
  const got: [string, string][] = [];
  const state = { up: false, down: 0 };
  const conn = new MqttConnection({
    url,
    topics,
    onMessage: (t, d) => got.push([t, new TextDecoder().decode(d)]),
    onUp: () => (state.up = true),
    onDown: () => state.down++,
    ...extra,
  });
  cleanup.push(() => conn.close());
  return { conn, got, state };
}
const bytes = (s: string) => new TextEncoder().encode(s);

describe('MQTT 연결 하나', () => {
  it('구독한 주제의 메시지만, 한글과 긴 내용도 그대로 받는다', async () => {
    const b = await broker();
    cleanup.push(b.stop);
    const a = connectTo(b.url, ['room/a', 'room/b']);
    const c = connectTo(b.url, ['room/c']);
    await until('연결', () => a.state.up && c.state.up);
    const long = '가나다'.repeat(20_000);
    c.conn.publish('room/a', bytes('안녕'));
    c.conn.publish('room/b', bytes(long));
    c.conn.publish('room/x', bytes('구독 안 함'));
    c.conn.publish('room/a', bytes(''));
    await until('도착', () => a.got.length === 3);
    expect(a.got).toEqual([
      ['room/a', '안녕'],
      ['room/b', long],
      ['room/a', ''],
    ]);
    expect(c.got).toEqual([]);
  });

  it('아이디와 비밀번호가 필요한 곳에도 연결하고, 틀리면 끊긴 것으로 안다', async () => {
    const b = await broker({ password: 'open' });
    cleanup.push(b.stop);
    const good = connectTo(b.url, ['t'], { username: 'public', password: 'open' });
    const bad = connectTo(b.url, ['t'], { username: 'public', password: 'nope' });
    await until('판정', () => good.state.up && bad.state.down === 1);
    expect(bad.state.up).toBe(false);
  });

  it('없는 서버면 끊겼다고 한 번만 알린다', async () => {
    const x = connectTo('ws://127.0.0.1:9', ['t']);
    await until('실패', () => x.state.down > 0);
    await sleep(50);
    expect(x.state).toEqual({ up: false, down: 1 });
  });

  it('조각나거나 여러 개가 붙어 와도 읽는다', async () => {
    const http = createServer();
    const ws = new WebSocketServer({ server: http });
    await listen(http);
    cleanup.push(() => (ws.clients.forEach((c) => c.terminate()), ws.close(), http.close()));
    const publish = (topic: string, body: string) => {
      const t = Buffer.from(topic);
      const d = Buffer.from(body);
      let n = 2 + t.length + d.length;
      const length: number[] = [];
      do {
        length.push(n > 127 ? (n % 128) | 128 : n);
        n = Math.floor(n / 128);
      } while (n);
      return Buffer.concat([Buffer.from([0x30, ...length, t.length >> 8, t.length & 255]), t, d]);
    };
    ws.on('connection', (socket) => {
      socket.once('message', () => {
        const all = Buffer.concat([
          Buffer.from([0x20, 2, 0, 0]),
          Buffer.from([0x90, 3, 0, 1, 0]),
          publish('t', '하나'),
          publish('t', 'x'.repeat(300)),
          Buffer.from([0xd0, 0]),
          publish('t', '셋'),
        ]);
        // 한 글자씩 보내다가 나머지는 한꺼번에 보낸다
        for (let i = 0; i < 330; i++) socket.send(all.subarray(i, i + 1));
        socket.send(all.subarray(330));
      });
    });
    const x = connectTo(`ws://127.0.0.1:${portOf(http)}`, ['t']);
    await until('모두 읽음', () => x.got.length === 3);
    expect(x.got.map(([, v]) => v)).toEqual(['하나', 'x'.repeat(300), '셋']);
    expect(x.state.down).toBe(0);
  });
});

describe('중계 서버 여러 곳', () => {
  const message = (n: number) => Uint8Array.from({ length: 40 }, (_, i) => (i === 0 ? 1 : i === 1 ? n : 7));
  const channel = (urls: string[], topics: string[]) => {
    const got: number[] = [];
    let changes = 0;
    const c = new Channel(
      urls.map((url) => ({ url })),
      topics,
      (_t, d) => got.push(d[1]),
      () => changes++,
    );
    cleanup.push(() => c.close());
    return { c, got, changes: () => changes };
  };

  it('여러 곳으로 와도 한 번만 받고, 한 곳이 죽어도 이어지며, 살아나면 다시 연결한다', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const one = await broker();
    const two = await broker();
    cleanup.push(two.stop);
    const urls = [one.url, two.url, 'ws://127.0.0.1:9'];
    const a = channel(urls, ['t']);
    const b = channel(urls, ['t']);
    a.c.openRelays();
    b.c.openRelays();
    await until('두 곳에 연결', () => a.c.relaysUp === 2 && b.c.relaysUp === 2);
    expect(a.c.relaysTotal).toBe(3);
    b.c.send('t', message(1));
    await until('도착', () => a.got.length > 0);
    await sleep(60);
    expect(a.got).toEqual([1]);
    expect(b.got).toEqual([]); // 내가 보낸 것은 되돌아와도 읽지 않는다

    await one.stop();
    await until('한 곳이 끊김', () => a.c.relaysUp === 1 && b.c.relaysUp === 1);
    b.c.send('t', message(2));
    await until('남은 곳으로 도착', () => a.got.length === 2);

    const again = await broker({ port: one.port });
    cleanup.push(again.stop);
    await until('다시 연결', () => a.c.relaysUp === 2 && b.c.relaysUp === 2, 8000);
  }, 15_000);

  it('같은 브라우저의 창끼리는 중계 서버 없이 주고받는다', async () => {
    const a = channel([], ['t']);
    const b = channel([], ['t']);
    b.c.send('t', message(5), 'local');
    b.c.send('t', message(6), 'relay');
    await until('도착', () => a.got.length > 0);
    await sleep(30);
    expect(a.got).toEqual([5]);
  });
});

describe('다시 연결하는 간격', () => {
  /** 켜져 있는 곳에만 연결되는 가짜 웹소켓. 연결을 시도한 때를 적어 둔다. */
  function fakeSockets() {
    const on = new Set<string>();
    const tries: { url: string; at: number }[] = [];
    const open = new Set<FakeSocket>();
    class FakeSocket {
      static readonly OPEN = 1;
      readyState = 0;
      bufferedAmount = 0;
      onopen?: () => void;
      onmessage?: (e: { data: ArrayBuffer }) => void;
      onclose?: () => void;
      constructor(readonly url: string) {
        tries.push({ url, at: Date.now() });
        setTimeout(() => (on.has(url) ? this.accept() : this.onclose?.()), 10);
      }
      private accept() {
        this.readyState = 1;
        open.add(this);
        this.onopen?.();
      }
      send(packet: Uint8Array) {
        const reply = { 0x10: [0x20, 2, 0, 0], 0x82: [0x90, 3, 0, 1, 0], 0xc0: [0xd0, 0] }[packet[0]];
        if (reply) setTimeout(() => this.onmessage?.({ data: Uint8Array.from(reply).buffer }), 5);
      }
      close() {
        this.readyState = 3;
        open.delete(this);
      }
    }
    vi.stubGlobal('WebSocket', FakeSocket);
    const off = (url: string) => {
      on.delete(url);
      for (const s of open) if (s.url === url) s.onclose?.();
    };
    /** 그 주소로 연결을 시도한 사이사이의 간격 */
    const gaps = (url: string, since: number) => {
      const times = tries.filter((t) => t.url === url && t.at >= since).map((t) => t.at);
      return times.slice(1).map((t, i) => t - times[i]);
    };
    return { on, off, tries, gaps };
  }

  afterEach(() => vi.useRealTimers());

  it('이어진 곳이 있으면 막힌 곳은 드물게, 모두 끊기면 곧바로 자주 시도한다', async () => {
    vi.useFakeTimers();
    const net = fakeSockets();
    const [good, bad] = ['ws://good', 'ws://bad'];
    net.on.add(good);
    const c = new Channel([{ url: good }, { url: bad }], ['t'], () => undefined, () => undefined);
    cleanup.push(() => c.close());
    c.openRelays();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(c.relaysUp).toBe(1);
    const slow = net.gaps(bad, Date.now() - 60_000);
    expect(Math.min(...slow)).toBeGreaterThan(14_000);

    net.off(good);
    const cutAt = Date.now();
    expect(c.relaysUp).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    for (const url of [good, bad]) {
      expect(net.tries.find((t) => t.url === url && t.at > cutAt)!.at - cutAt, url).toBeLessThan(2100);
      expect(Math.max(...net.gaps(url, cutAt)), url).toBeLessThan(6500);
    }

    net.on.add(bad);
    await vi.advanceTimersByTimeAsync(6500);
    expect(c.relaysUp).toBe(1);
  });
});

describe('중계 서버 주소', () => {
  it('내 컴퓨터의 주소만 바꿔 쓸 수 있다', () => {
    expect(relaysFrom('?relay=ws://localhost:9001,ws://127.0.0.1:9002')).toEqual([{ url: 'ws://localhost:9001' }, { url: 'ws://127.0.0.1:9002' }]);
    expect(relaysFrom('?relay=ws://127.0.0.1:9001/mqtt')).toEqual([{ url: 'ws://127.0.0.1:9001/mqtt' }]);
    for (const url of ['wss://evil.example:443/mqtt', 'ws://localhost:9001@evil.example', 'ws://localhost:9001/x@evil.example', 'ws://localhost.evil.example:9001']) {
      expect(relaysFrom(`?relay=${url}`), url).toBe(PUBLIC_RELAYS);
    }
    expect(relaysFrom('?room=1234')).toBe(PUBLIC_RELAYS);
  });
});
