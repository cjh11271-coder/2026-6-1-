/**
 * 기기 사이의 통로.
 *
 * - 인터넷: 무료 공개 중계 서버 여러 곳에 한꺼번에 연결해, 한 곳이 막히거나 느려도 이어지게 한다.
 * - 같은 브라우저의 다른 창(선생님이 띄운 TV 화면 등): 인터넷을 거치지 않고 바로 주고받는다.
 *
 * 같은 메시지가 여러 길로 오므로 앞부분(IV)으로 구별해 한 번만 처리한다.
 */
import { after } from './clock.ts';
import { ivOf } from './crypto.ts';
import { MqttConnection } from './mqtt.ts';

export interface Relay {
  url: string;
  username?: string;
  password?: string;
}

/** 앞의 두 곳은 학교에서 거의 막지 않는 443 포트를 쓴다 */
export const PUBLIC_RELAYS: readonly Relay[] = [
  { url: 'wss://mqtt.eclipseprojects.io:443/mqtt' },
  { url: 'wss://public.cloud.shiftr.io:443', username: 'public', password: 'public' },
  { url: 'wss://broker.emqx.io:8084/mqtt' },
  { url: 'wss://broker.hivemq.com:8884/mqtt' },
  { url: 'wss://test.mosquitto.org:8081/mqtt' },
];

/** 개발할 때만: 주소에 ?relay=ws://localhost:9001 을 붙이면 내 컴퓨터에서 띄운 중계 서버를 쓴다 */
export function relaysFrom(search: string): readonly Relay[] {
  const own = (new URLSearchParams(search).get('relay') ?? '').split(',').filter((url) => /^ws:\/\/(localhost|127\.0\.0\.1):\d+(\/\w*)?$/.test(url));
  return own.length ? own.map((url) => ({ url })) : PUBLIC_RELAYS;
}

/** local: 같은 브라우저 안에서 온 것 */
export type Via = 'local' | 'relay';
export type OnMessage = (topic: string, data: Uint8Array, via: Via) => void;

export interface Transport {
  send(topic: string, data: Uint8Array, via?: Via | 'both'): void;
  /** 중계 서버에 연결을 시작한다. 이미 했으면 그대로 둔다. */
  openRelays(): void;
  readonly relaysUp: number;
  readonly relaysTotal: number;
  close(): void;
}

/** 연결을 만드는 함수. 시험할 때는 가짜로 바꿔 끼운다. */
export type MakeChannel = (topics: readonly string[], onMessage: OnMessage, onChange: () => void) => Transport;

/** 이 화면이 쓰는 연결 */
export const connect: MakeChannel = (topics, onMessage, onChange) =>
  new Channel(relaysFrom(globalThis.location?.search ?? ''), topics, onMessage, onChange);

const REMEMBER = 4000;
const MAX_WAIT_MS = 20_000;
const MAX_WAIT_ALONE_MS = 5000;

class Pool {
  private readonly links: { relay: Relay; conn: MqttConnection | null; up: boolean; fails: number; stopWait: () => void }[];
  private closed = false;

  constructor(
    relays: readonly Relay[],
    private readonly topics: readonly string[],
    private readonly onMessage: (topic: string, data: Uint8Array) => void,
    private readonly onChange: () => void,
  ) {
    this.links = relays.map((relay) => ({ relay, conn: null, up: false, fails: 0, stopWait: () => undefined }));
    for (const link of this.links) this.connect(link);
  }

  get up(): number {
    return this.links.filter((x) => x.up).length;
  }

  private connect(link: Pool['links'][number]): void {
    link.stopWait();
    const down = () => {
      const was = link.up;
      link.up = false;
      link.conn = null;
      link.fails = was ? 0 : link.fails + 1;
      if (this.closed) return;
      // 막혀 있는 곳은 점점 드물게 다시 시도한다. 하나도 이어지지 않았을 때는 더 자주 한다.
      const most = this.up ? MAX_WAIT_MS : MAX_WAIT_ALONE_MS;
      link.stopWait = after(Math.min(most, 1000 * 2 ** link.fails) * (0.75 + Math.random() * 0.5), () => this.connect(link));
      if (!was) return;
      if (!this.up) this.hurry();
      this.onChange();
    };
    try {
      link.conn = new MqttConnection({
        ...link.relay,
        topics: this.topics,
        onMessage: this.onMessage,
        onUp: () => {
          link.up = true;
          link.fails = 0;
          this.onChange();
        },
        onDown: down,
      });
    } catch {
      down(); // 주소가 잘못됐거나 웹소켓이 막혀 있다
    }
  }

  publish(topic: string, data: Uint8Array): void {
    for (const link of this.links) if (link.up) link.conn!.publish(topic, data);
  }

  /** 화면이 다시 켜졌거나 인터넷이 돌아왔을 때 기다리지 않고 바로 다시 연결한다 */
  wake(): void {
    for (const link of this.links) {
      if (link.conn) link.conn.check();
      else this.connect(link);
    }
  }

  /** 마지막 한 곳까지 끊기면, 오래 기다리고 있던 곳도 곧 다시 시도한다 */
  private hurry(): void {
    for (const link of this.links) {
      if (link.conn) continue;
      link.stopWait();
      link.stopWait = after(500 + Math.random() * 1500, () => this.connect(link));
    }
  }

  close(): void {
    this.closed = true;
    for (const link of this.links) {
      link.stopWait();
      link.conn?.close();
      link.up = false;
    }
  }
}

export class Channel implements Transport {
  private pool: Pool | null = null;
  private readonly local: BroadcastChannel | null;
  private seen = new Set<string>();

  constructor(
    private readonly relays: readonly Relay[],
    private readonly topics: readonly string[],
    private readonly onMessage: OnMessage,
    private readonly onChange: () => void,
  ) {
    this.local = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('corrupt-police');
    if (this.local) {
      this.local.onmessage = ({ data }: MessageEvent<{ topic: string; data: Uint8Array }>) => this.receive(data.topic, data.data, 'local');
    }
    globalThis.addEventListener?.('online', this.wake);
    globalThis.document?.addEventListener('visibilitychange', this.wake);
  }

  openRelays(): void {
    this.pool ??= new Pool(this.relays, this.topics, (topic, data) => this.receive(topic, data, 'relay'), this.onChange);
  }

  get relaysUp(): number {
    return this.pool?.up ?? 0;
  }

  get relaysTotal(): number {
    return this.relays.length;
  }

  send(topic: string, data: Uint8Array, via: Via | 'both' = 'both'): void {
    this.remember(ivOf(data)); // 내가 보낸 것이 되돌아와도 읽지 않는다
    if (via !== 'relay') this.local?.postMessage({ topic, data });
    if (via !== 'local') this.pool?.publish(topic, data);
  }

  close(): void {
    this.pool?.close();
    this.local?.close();
    globalThis.removeEventListener?.('online', this.wake);
    globalThis.document?.removeEventListener('visibilitychange', this.wake);
  }

  private readonly wake = () => {
    if (!globalThis.document?.hidden) this.pool?.wake();
  };

  private receive(topic: string, data: Uint8Array, via: Via): void {
    if (!this.topics.includes(topic)) return;
    const id = ivOf(data);
    if (this.seen.has(id)) return;
    this.remember(id);
    this.onMessage(topic, data, via);
  }

  private remember(id: string): void {
    this.seen.add(id);
    if (this.seen.size > REMEMBER) this.seen = new Set([...this.seen].slice(-REMEMBER / 2));
  }
}
