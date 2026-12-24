/**
 * 선생님 화면 쪽 통신.
 *
 * 학생 기기의 요청을 받아 게임에 전하고, 바뀐 내용을 보낸다.
 * 모두에게 보이는 내용은 한 번만 뿌리고, 그 학생만 볼 내용은 그 기기만 열 수 있게 잠가서 보낸다.
 */
import { after, every } from './clock.ts';
import { fromBase64, headOf, importPrivate, importShared, pairKey, deviceId, PUB, roomKeys, seal, toBase64, unseal, type HostKeys } from './crypto.ts';
import { KIND, seatTag, TIMING, VERSION, type Beacon, type Call, type Result, type Shared, type ToDevice, type ToHost } from './protocol.ts';
import type { MakeChannel, Transport, Via } from './relays.ts';
import { Outgoing, type StreamMessage } from './stream.ts';

export interface HostApi {
  /** 모두에게 보이는 내용 */
  shared(): unknown;
  /** 그 자리의 학생에게만 보이는 내용. 없는 자리면 null */
  own(seat: string): unknown;
  /** 요청을 처리한다. 할 수 없으면 이유를 담은 오류를 던진다. */
  call(seat: string | undefined, call: Call): void;
  /** 학생에게 보여 줄 오류 문구 */
  reason(e: unknown): string;
}

export interface HostEvents {
  /** 접속한 학생이나 중계 서버 연결이 바뀜 */
  onChange: () => void;
  /** 같은 방을 다른 곳에서 새로 열었음 */
  onReplaced: () => void;
  /** 다른 선생님이 우연히 같은 방 번호를 쓰고 있음 */
  onClash: () => void;
}

interface Peer {
  id: string;
  key: CryptoKey;
  topic: string;
  via: Via;
  heard: number;
  seat?: string;
  watch: boolean;
  /** 마지막으로 처리한 요청의 번호와 최근의 답 */
  last: number;
  results: Map<number, Result>;
  /** 이 기기가 자기 정보를 몇 번째까지 받았다고 알려 왔는지 */
  has: number;
  /** 몇 번째까지 보냈는지 */
  sent: number;
  sentAt: number;
}

const MAX_PEERS = 300;
const MAX_MESSAGE = 32 * 1024;
const KEEP_RESULTS = 30;
const KEEP_HANDLED = 300;

export class Host {
  private topic = '';
  private roomKey!: CryptoKey;
  private privateKey!: CryptoKey;
  private sharedKey!: CryptoKey;
  private channel: Transport | null = null;
  private readonly peers = new Map<string, Peer>();
  private readonly shared = new Outgoing();
  private readonly own = new Map<string, Outgoing>();
  /** 공개 정보를 몇 번째까지 뿌렸는지 */
  private cast = 0;
  private castAt = 0;
  private beaconAt = 0;
  private pushing: (() => void) | null = null;
  private line: Promise<void> = Promise.resolve();
  private readonly stops: (() => void)[] = [];
  private farewell: Uint8Array | null = null;
  private closed = false;

  constructor(
    private readonly code: string,
    private readonly keys: HostKeys,
    readonly boot: number,
    /**
     * 기기마다 마지막으로 처리한 요청의 번호. 게임과 함께 저장해 두면,
     * 교사용 화면을 새로 연 뒤에 같은 요청이 다시 와도 두 번 처리하지 않는다.
     */
    private readonly handled: Record<string, number>,
    private readonly api: HostApi,
    private readonly events: HostEvents,
    private readonly connect: MakeChannel,
  ) {
    for (const id of Object.keys(handled).slice(0, -KEEP_HANDLED)) delete handled[id];
  }

  async start(): Promise<void> {
    const [room, privateKey, sharedKey] = await Promise.all([
      roomKeys(this.code),
      importPrivate(this.keys.priv),
      importShared(this.keys.shared),
    ]);
    if (this.closed) return;
    this.topic = room.topic;
    this.roomKey = room.key;
    this.privateKey = privateKey;
    this.sharedKey = sharedKey;
    this.farewell = await this.sealBeacon('away');
    if (this.closed) return;
    this.channel = this.connect(
      [`${this.topic}/h`, `${this.topic}/b`],
      (_topic, data, via) => {
        // 온 순서대로 하나씩 처리한다
        this.line = this.line.then(() => this.receive(data, via)).catch(() => undefined);
      },
      () => {
        void this.beacon();
        this.events.onChange();
      },
    );
    this.channel.openRelays();
    this.shared.update(this.api.shared());
    void this.beacon();
    this.stops.push(every(TIMING.beacon, () => void this.beacon()));
  }

  get relaysUp(): number {
    return this.channel?.relaysUp ?? 0;
  }

  get relaysTotal(): number {
    return this.channel?.relaysTotal ?? 0;
  }

  /** 지금 접속해 있는 자리 */
  online(): Set<string> {
    const since = Date.now() - TIMING.offline;
    const seats = new Set<string>();
    for (const p of this.peers.values()) if (p.seat && p.heard > since) seats.add(p.seat);
    return seats;
  }

  /** 게임이 바뀌었을 때 부른다. 잠깐 모았다가 한꺼번에 보낸다. */
  changed(): void {
    if (this.pushing || this.closed) return;
    const wait = Math.max(20, this.castAt + TIMING.push - Date.now());
    this.pushing = after(wait, () => {
      this.pushing = null;
      this.push();
    });
  }

  /** 방을 지울 때: 기기들에 알리고 닫는다 */
  async end(): Promise<void> {
    if (this.closed) return;
    this.stop();
    if (this.channel) this.channel.send(`${this.topic}/b`, await this.sealBeacon('closed'));
    this.disconnect();
  }

  /** 창을 닫거나 다른 방을 열 때. 창이 닫히는 순간에도 보낼 수 있게 미리 만들어 둔 인사를 쓴다. */
  close(): void {
    if (this.closed) return;
    this.stop();
    if (this.channel && this.farewell) this.channel.send(`${this.topic}/b`, this.farewell);
    this.disconnect();
  }

  private stop(): void {
    this.closed = true;
    this.pushing?.();
    for (const stop of this.stops) stop();
  }

  private disconnect(): void {
    // 마지막 메시지가 나갈 틈을 준다
    after(300, () => this.channel?.close());
  }

  // ───── 보내기 ─────

  private sealBeacon(end?: Beacon['end']): Promise<Uint8Array> {
    const b: Beacon = { v: VERSION, pub: this.keys.pub, boot: this.boot, n: this.shared.n, end };
    return seal(this.roomKey, KIND.beacon, b);
  }

  private async beacon(): Promise<void> {
    if (this.closed || !this.channel) return;
    this.beaconAt = Date.now();
    this.channel.send(`${this.topic}/b`, await this.sealBeacon());
  }

  private async post(peer: Peer, m: Omit<ToDevice, 'boot' | 'now'>): Promise<void> {
    const now = Date.now();
    peer.sentAt = now;
    if (m.own) peer.sent = m.own.n;
    const data = await seal(peer.key, KIND.toDevice, { boot: this.boot, now, ...m } satisfies ToDevice, { padded: true });
    this.channel?.send(peer.topic, data, peer.via);
  }

  private async broadcast(m: StreamMessage): Promise<void> {
    const recent = Date.now() - 60_000;
    const far = [...this.peers.values()].some((p) => p.via === 'relay' && p.heard > recent);
    const data = await seal(this.sharedKey, KIND.shared, { boot: this.boot, ...m } satisfies Shared);
    this.channel?.send(`${this.topic}/p`, data, far ? 'both' : 'local');
  }

  private ownStream(seat: string): Outgoing | null {
    const view = this.api.own(seat);
    if (!view) {
      this.own.delete(seat);
      return null;
    }
    let stream = this.own.get(seat);
    if (!stream) this.own.set(seat, (stream = new Outgoing()));
    stream.update(view);
    return stream;
  }

  private push(): void {
    this.shared.update(this.api.shared());
    this.castAt = Date.now();
    const news = this.shared.n > this.cast ? this.shared.cast() : undefined;
    this.cast = this.shared.n;
    if (news) void this.broadcast(news);
    const since = Date.now() - TIMING.offline;
    for (const peer of this.peers.values()) {
      if (!peer.seat || peer.heard < since) continue;
      const stream = this.ownStream(peer.seat);
      if (!stream) {
        void this.post(peer, { denied: seatTag(peer.seat) });
        peer.seat = undefined;
        continue;
      }
      const own = stream.n > peer.sent ? stream.since(peer.has) : undefined;
      if (own) void this.post(peer, { own: { ...own, seat: seatTag(peer.seat) } });
    }
  }

  // ───── 받기 ─────

  private async receive(data: Uint8Array, via: Via): Promise<void> {
    if (this.closed || data.length > MAX_MESSAGE) return;
    switch (data[0]) {
      case KIND.knock:
        await unseal(this.roomKey, data);
        // 여러 기기가 한꺼번에 찾아도 답은 한 번이면 된다
        if (Date.now() - this.beaconAt > 250) void this.beacon();
        return;
      case KIND.beacon:
        this.meet((await unseal(this.roomKey, data)) as Beacon);
        return;
      case KIND.toHost: {
        const peer = await this.peer(headOf(data, PUB), via);
        const message = (await unseal(peer.key, data, PUB)) as ToHost;
        // 푸는 사이에 닫혔으면 이미 저장도 끝났다. 처리하지 않고 다음에 열릴 화면에 맡긴다.
        if (!this.closed) this.handle(peer, message, via);
      }
    }
  }

  /** 같은 방 번호로 신호를 보내는 다른 선생님 화면을 만났을 때 */
  private meet(other: Beacon): void {
    if (other.end) return;
    if (other.pub !== this.keys.pub) this.events.onClash();
    else if (other.boot > this.boot) this.events.onReplaced();
  }

  private async peer(pub: Uint8Array, via: Via): Promise<Peer> {
    const name = toBase64(pub);
    const known = this.peers.get(name);
    if (known) return known;
    const [key, id] = await Promise.all([pairKey(this.privateKey, pub), deviceId(pub)]);
    const peer: Peer = {
      id,
      key,
      topic: `${this.topic}/d/${id}`,
      via,
      heard: 0,
      watch: false,
      last: this.handled[id] ?? 0,
      results: new Map(),
      has: 0,
      sent: 0,
      sentAt: 0,
    };
    if (this.peers.size >= MAX_PEERS) {
      const oldest = [...this.peers].reduce((a, b) => (a[1].heard < b[1].heard ? a : b));
      this.peers.delete(oldest[0]);
      delete this.handled[oldest[1].id];
    }
    this.peers.set(name, peer);
    return peer;
  }

  private handle(peer: Peer, m: ToHost, via: Via): void {
    const now = Date.now();
    const wasOnline = Boolean(peer.seat) && now - peer.heard < TIMING.offline;
    peer.via = via;
    peer.heard = now;
    peer.seat = m.seat;
    peer.watch = m.watch === true;

    const reply: Omit<ToDevice, 'boot' | 'now'> = { t: m.t };
    if (m.calls?.length) reply.results = m.calls.map((call) => this.run(peer, call));
    // 방금 입장했으면 아직 가진 것이 없다
    peer.has = peer.seat === m.seat ? m.have[1] : 0;

    const stream = peer.seat ? this.ownStream(peer.seat) : null;
    if (peer.seat && !stream) {
      reply.denied = seatTag(peer.seat);
      peer.seat = undefined;
    }
    // 방금 보낸 것이 가는 중일 수 있으므로, 급하지 않으면 다음 신호 때 다시 확인한다
    const settled = now - Math.max(this.castAt, peer.sentAt) > 1500;
    if (m.ask || m.calls?.length || settled) {
      if (stream || peer.watch) {
        this.shared.update(this.api.shared());
        reply.shared = this.shared.since(m.have[0]);
        if (m.have[0] === 0) reply.key = this.keys.shared;
      }
      const own = stream?.since(peer.has);
      if (own) reply.own = { ...own, seat: seatTag(peer.seat!) };
    }
    if (m.ask || reply.results || reply.denied || reply.shared || reply.own) void this.post(peer, reply);
    if (!wasOnline && peer.seat) this.events.onChange();
  }

  /** 같은 요청이 다시 와도 한 번만 처리하고, 처음에 한 답을 돌려준다 */
  private run(peer: Peer, call: Call): Result {
    let result = peer.results.get(call.i);
    if (!result) {
      result = { i: call.i };
      if (call.i > peer.last) {
        peer.last = this.handled[peer.id] = call.i;
        try {
          this.api.call(peer.seat, call);
        } catch (e) {
          result.error = this.api.reason(e);
        }
        peer.results.set(call.i, result);
        if (peer.results.size > KEEP_RESULTS) peer.results.delete(peer.results.keys().next().value!);
      }
    }
    // 입장했으면 답과 함께 첫 화면도 받을 수 있게 바로 그 자리에 앉힌다
    if ('join' in call && !result.error) peer.seat = call.token;
    return result;
  }
}

/** 저장해 둔 열쇠가 쓸 수 있는 것인지 */
export async function checkKeys(keys: HostKeys): Promise<boolean> {
  try {
    await Promise.all([importPrivate(keys.priv), importShared(keys.shared)]);
    return fromBase64(keys.pub).length === PUB;
  } catch {
    return false;
  }
}
