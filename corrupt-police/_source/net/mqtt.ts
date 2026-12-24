/**
 * 아주 작은 MQTT 3.1.1 클라이언트 (웹소켓, QoS 0).
 *
 * 흔히 쓰는 라이브러리는 용량이 크고, 가려진 탭에서 느려지는 타이머로 메시지를 나른다.
 * 여기서는 받는 즉시 처리하고, 필요한 기능(연결, 구독, 보내기, 살아 있는지 확인)만 갖춘다.
 */
import { after, every } from './clock.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const CONNECT = 0x10;
const CONNACK = 0x20;
const PUBLISH = 0x30;
const SUBSCRIBE = 0x82;
const SUBACK = 0x90;
const PINGREQ = 0xc0;
const PINGRESP = 0xd0;
const DISCONNECT = 0xe0;

const u16 = (n: number): number[] => [n >> 8, n & 255];
const text = (s: string): Uint8Array => {
  const b = encoder.encode(s);
  return Uint8Array.of(...u16(b.length), ...b);
};

function packet(type: number, ...parts: (Uint8Array | number[])[]): Uint8Array {
  let length = parts.reduce((n, p) => n + p.length, 0);
  const head = [type];
  // 남은 길이는 7비트씩 나눠 적는다
  do {
    const low = length % 128;
    length = Math.floor(length / 128);
    head.push(length > 0 ? low | 128 : low);
  } while (length > 0);
  const out = new Uint8Array(head.length + parts.reduce((n, p) => n + p.length, 0));
  out.set(head);
  let at = head.length;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export interface MqttOptions {
  url: string;
  username?: string;
  password?: string;
  topics: readonly string[];
  onMessage: (topic: string, data: Uint8Array) => void;
  /** 구독까지 끝나 쓸 수 있을 때 */
  onUp: () => void;
  /** 끊겼을 때. 연결하지 못했을 때도 부른다. 한 번만 부른다. */
  onDown: () => void;
}

const KEEPALIVE_S = 30;
const PING_MS = 10_000;
/** 확인 신호를 두 번 보내도 아무 답이 없으면 끊긴 것으로 본다 */
const SILENT_MS = 25_000;
const CONNECT_MS = 10_000;
/** 이만큼 밀려 있으면 느린 연결이므로 더 쌓지 않는다 */
const MAX_BACKLOG = 512 * 1024;

/** 한 번의 연결. 끊기면 버리고 새로 만든다. */
export class MqttConnection {
  private readonly ws: WebSocket;
  private readonly stops: (() => void)[] = [];
  private rest = new Uint8Array();
  private up = false;
  private done = false;
  private heard = Date.now();

  constructor(private readonly opt: MqttOptions) {
    this.ws = new WebSocket(opt.url, ['mqtt']);
    this.ws.binaryType = 'arraybuffer';
    this.ws.onopen = () => this.connect();
    this.ws.onmessage = (e) => {
      try {
        this.receive(new Uint8Array(e.data as ArrayBuffer));
      } catch {
        this.fail();
      }
    };
    this.ws.onclose = this.ws.onerror = () => this.fail();
    this.stops.push(after(CONNECT_MS, () => !this.up && this.fail()));
  }

  /** 보냈으면 true */
  publish(topic: string, data: Uint8Array): boolean {
    if (!this.up || this.ws.readyState !== WebSocket.OPEN || this.ws.bufferedAmount > MAX_BACKLOG) return false;
    this.ws.send(packet(PUBLISH, text(topic), data));
    return true;
  }

  /** 기기가 잠들었다 깨어나면 끊긴 줄 모르는 연결이 남아 있을 수 있어 확인한다 */
  check(): void {
    if (Date.now() - this.heard > SILENT_MS) this.fail();
    else if (this.up && this.ws.readyState === WebSocket.OPEN) this.ws.send(packet(PINGREQ));
  }

  close(): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(packet(DISCONNECT));
    this.stop();
  }

  private stop(): void {
    this.done = true;
    this.up = false;
    for (const stop of this.stops) stop();
    this.ws.onopen = this.ws.onmessage = this.ws.onclose = this.ws.onerror = null;
    this.ws.close();
  }

  private fail(): void {
    if (this.done) return;
    this.stop();
    this.opt.onDown();
  }

  private connect(): void {
    const { username, password } = this.opt;
    const id = `cp${Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
    const flags = 0x02 | (username === undefined ? 0 : 0x80) | (password === undefined ? 0 : 0x40);
    this.ws.send(
      packet(
        CONNECT,
        text('MQTT'),
        [4, flags, ...u16(KEEPALIVE_S)],
        text(id),
        username === undefined ? [] : text(username),
        password === undefined ? [] : text(password),
      ),
    );
  }

  /** 한 덩어리에 여러 개가 붙어 오거나 하나가 나뉘어 올 수 있다 */
  private receive(chunk: Uint8Array): void {
    this.heard = Date.now();
    let data = chunk;
    if (this.rest.length) {
      data = new Uint8Array(this.rest.length + chunk.length);
      data.set(this.rest);
      data.set(chunk, this.rest.length);
    }
    let at = 0;
    while (!this.done) {
      let length = 0;
      let head = 1;
      let more = true;
      for (let shift = 1; more; shift *= 128, head++) {
        if (head > 4) throw new Error('길이가 잘못된 패킷');
        if (at + head >= data.length) break;
        const b = data[at + head];
        length += (b & 127) * shift;
        more = b > 127;
      }
      if (more || at + head + length > data.length) break;
      this.handle(data[at], data.subarray(at + head, at + head + length));
      at += head + length;
    }
    this.rest = data.slice(at);
  }

  private handle(head: number, body: Uint8Array): void {
    switch (head & 0xf0) {
      case CONNACK:
        if (body[1] !== 0) return this.fail();
        this.ws.send(packet(SUBSCRIBE, u16(1), ...this.opt.topics.flatMap((t) => [text(t), [0]])));
        return;
      case SUBACK:
        if (body.subarray(2).some((code) => code > 2)) return this.fail();
        this.up = true;
        this.stops.push(every(PING_MS, () => this.check()));
        this.opt.onUp();
        return;
      case PUBLISH: {
        const n = (body[0] << 8) | body[1];
        // QoS 0 으로만 구독하지만, 1 이상으로 오면 번호 두 칸을 건너뛴다
        const start = 2 + n + (head & 0x06 ? 2 : 0);
        this.opt.onMessage(decoder.decode(body.subarray(2, 2 + n)), body.slice(start));
        return;
      }
      case PINGRESP:
        return;
    }
  }
}
