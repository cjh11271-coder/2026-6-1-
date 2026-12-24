/**
 * 학생 기기와 TV 화면 쪽 통신.
 *
 * 방 번호로 선생님 화면을 찾아 연결하고, 받은 내용을 합쳐 화면에 보일 것(view)을 만든다.
 * 끊기면 저절로 다시 연결하고, 못 받은 내용은 다시 달라고 한다.
 */
import type { PlayerAction } from '../shared/types.ts';
import { after, every } from './clock.ts';
import { deviceId, fromBase64, importShared, newDeviceKeys, pairKey, randomBytes, roomKeys, seal, unseal } from './crypto.ts';
import type { Json } from './json.ts';
import { KIND, seatTag, TIMING, VERSION, type Beacon, type Call, type Shared, type ToDevice, type ToHost } from './protocol.ts';
import type { MakeChannel, Transport } from './relays.ts';
import { Incoming, keepSame, type StreamMessage } from './stream.ts';

/**
 * connecting: 선생님 화면을 찾는 중
 * ok: 연결됨
 * noRelay: 인터넷 중계 서버에 하나도 연결되지 않음
 * noHost: 중계 서버에는 연결됐지만 선생님 화면이 답하지 않음 (방 번호가 틀렸거나 교사용 화면이 닫힘)
 * closed: 선생님이 방을 지움
 * denied: 자리가 없어짐 (다른 기기로 재입장했거나 명단에서 빠짐)
 * outdated: 선생님 화면과 버전이 달라 새로 고쳐야 함
 */
export type LinkStatus = 'connecting' | 'ok' | 'noRelay' | 'noHost' | 'closed' | 'denied' | 'outdated';

interface Waiting {
  call: Call;
  until: number;
  resolve: () => void;
  reject: (e: Error) => void;
}

/** Call 에서 번호를 뺀 것 */
type Ask = Call extends infer C ? (C extends Call ? Omit<C, 'i'> : never) : never;

const newSeat = (): string => btoa(String.fromCharCode(...randomBytes(18))).replaceAll('+', '-').replaceAll('/', '_');

export class Device {
  status: LinkStatus = 'connecting';
  /** 화면에 보일 내용. 아직 받지 못했으면 null */
  view: Json = null;
  /** 선생님 화면의 시각 - 내 시각 (밀리초) */
  offset = 0;

  private seat: string | undefined;
  /** 입장하려고 보낸 이름과 자리 */
  private ticket: { name: string; token: string } | null = null;
  private topic = '';
  private roomKey!: CryptoKey;
  private keys!: { pub: Uint8Array; priv: CryptoKey };
  private channel: Transport | null = null;
  private pair: CryptoKey | null = null;
  private hostPub = '';
  private boot = 0;
  private sharedKey: CryptoKey | null = null;
  private shared = new Incoming();
  private own = new Incoming();
  private readonly calls = new Map<number, Waiting>();
  private lastCall = 0;
  private readonly startedAt = Date.now();
  private heardAt = 0;
  private sentAt = 0;
  private bestTrip = Infinity;
  /** 받은 내용의 짝이 맞지 않아 기다리기 시작한 때 */
  private mismatchSince = 0;
  private outdated = false;
  private ended = false;
  private denied = false;
  private line: Promise<void> = Promise.resolve();
  private readonly stops: (() => void)[] = [];
  private closed = false;

  constructor(
    private readonly opt: {
      code: string;
      seat?: string;
      /** 공개 화면만 보는 기기 */
      watch?: boolean;
      connect: MakeChannel;
      onChange: () => void;
    },
  ) {
    this.seat = opt.seat;
    void this.start();
  }

  /** 이름을 적고 입장한다. 성공하면 자리를 돌려준다. */
  async join(name: string): Promise<string> {
    // 자리를 여기서 정해 보내면, 답을 못 받아 다시 보내거나 다시 눌러도 두 번 입장하지 않는다
    if (this.ticket?.name !== name) this.ticket = { name, token: newSeat() };
    const { token } = this.ticket;
    await this.ask({ join: name, token });
    return token;
  }

  act(action: PlayerAction): Promise<void> {
    return this.ask({ act: action });
  }

  /** 자리를 버린다. 같은 방에 다시 입장할 수 있다. */
  forget(): void {
    this.ticket = null;
    this.takeSeat(undefined);
    this.view = null;
    this.updateStatus();
  }

  close(): void {
    this.closed = true;
    for (const stop of this.stops) stop();
    globalThis.document?.removeEventListener('visibilitychange', this.onVisible);
    this.channel?.close();
    for (const w of this.calls.values()) w.reject(new Error('화면을 닫았습니다.'));
    this.calls.clear();
  }

  private async start(): Promise<void> {
    const [room, keys] = await Promise.all([roomKeys(this.opt.code), newDeviceKeys()]);
    const id = await deviceId(keys.pub);
    if (this.closed) return;
    this.topic = room.topic;
    this.roomKey = room.key;
    this.keys = keys;
    this.channel = this.opt.connect(
      [`${this.topic}/b`, `${this.topic}/p`, `${this.topic}/d/${id}`],
      (_topic, data) => {
        this.line = this.line.then(() => this.receive(data)).catch(() => undefined);
      },
      () => {
        // 중계 서버가 새로 연결됐으면 그 길로 바로 인사한다
        if (this.channel?.relaysUp) this.hello();
        this.updateStatus();
      },
    );
    this.hello();
    // 같은 브라우저에 교사용 화면이 있으면 인터넷을 거치지 않는다
    this.stops.push(after(TIMING.local, () => !this.heardAt && this.channel?.openRelays()));
    this.stops.push(every(TIMING.check, () => this.check()));
    globalThis.document?.addEventListener('visibilitychange', this.onVisible);
  }

  private readonly onVisible = () => {
    if (!document.hidden) this.hello();
  };

  // ───── 보내기 ─────

  private ask(what: Ask): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new Error('화면을 닫았습니다.'));
      const i = ++this.lastCall;
      this.calls.set(i, { call: { i, ...what }, until: Date.now() + TIMING.giveUp, resolve, reject });
      void this.report(true);
    });
  }

  /** 선생님 화면을 아직 모르면 찾고, 알면 상태를 알리고 새 내용을 달라고 한다 */
  private hello(): void {
    if (this.closed || !this.channel) return;
    if (this.pair) void this.report(true);
    else {
      this.sentAt = Date.now();
      const { channel, topic } = this;
      void seal(this.roomKey, KIND.knock, 0).then((data) => channel.send(`${topic}/h`, data));
    }
  }

  private async report(ask: boolean): Promise<void> {
    if (this.closed || !this.pair || !this.channel) return;
    this.sentAt = Date.now();
    const m: ToHost = {
      t: this.sentAt,
      seat: this.seat,
      watch: this.opt.watch,
      have: [this.shared.n, this.own.n],
      ask: ask || undefined,
      calls: this.calls.size ? [...this.calls.values()].map((w) => w.call) : undefined,
    };
    this.channel.send(`${this.topic}/h`, await seal(this.pair, KIND.toHost, m, { head: this.keys.pub, padded: true }));
  }

  /** 자주 불리며, 밀린 요청을 다시 보내고 끊겼는지 살핀다 */
  private check(): void {
    const now = Date.now();
    for (const [i, w] of this.calls) {
      if (now < w.until) continue;
      this.calls.delete(i);
      w.reject(new Error('선생님 화면에 전하지 못했습니다. 연결을 확인하고 다시 해 주세요.'));
    }
    if (this.heardAt && now - this.heardAt > TIMING.lost / 2) this.channel?.openRelays();
    const quiet = now - this.sentAt;
    if (!this.pair) {
      if (quiet > TIMING.retry) this.hello();
    } else if (this.calls.size ? quiet > TIMING.retry : quiet > TIMING.heartbeat) {
      void this.report(this.calls.size > 0 || !this.boot);
    } else if (this.mismatchSince && now - this.mismatchSince > TIMING.check) {
      this.mismatchSince = now;
      void this.report(true);
    }
    this.updateStatus();
  }

  // ───── 받기 ─────

  private async receive(data: Uint8Array): Promise<void> {
    if (this.closed) return;
    switch (data[0]) {
      case KIND.beacon:
        return this.meet((await unseal(this.roomKey, data)) as Beacon);
      case KIND.toDevice:
        if (this.pair) await this.take((await unseal(this.pair, data)) as ToDevice);
        return;
      case KIND.shared: {
        if (!this.sharedKey) return;
        const m = (await unseal(this.sharedKey, data)) as Shared;
        if (m.boot !== this.boot) return;
        this.heardAt = Date.now();
        this.merge(m);
      }
    }
  }

  private async meet(b: Beacon): Promise<void> {
    const now = Date.now();
    if (b.pub !== this.hostPub) {
      // 처음 만난 선생님 화면을 기억한다. 그 화면이 살아 있는 동안에는 다른 신호를 믿지 않는다.
      if (b.end || (this.heardAt && now - this.heardAt < TIMING.lost)) return;
      this.pair = await pairKey(this.keys.priv, fromBase64(b.pub));
      this.hostPub = b.pub;
      this.boot = 0;
      this.sharedKey = null;
    }
    if (b.boot < this.boot) return;
    this.outdated = b.v !== VERSION;
    if (b.end) {
      this.ended = b.end === 'closed';
      this.heardAt = 1; // 바로 끊긴 것으로 본다
      this.updateStatus();
      return;
    }
    this.ended = false;
    this.heardAt = now;
    if (b.boot > this.boot) this.reboot(b.boot);
    else if (this.viewing && b.n > this.shared.n) this.mismatchSince ||= now;
    this.updateStatus();
  }

  /** 교사용 화면이 처음이거나 새로 열렸을 때 */
  private reboot(boot: number): void {
    const first = !this.boot;
    this.boot = boot;
    this.bestTrip = Infinity;
    this.shared = new Incoming();
    this.own = new Incoming();
    if (!first) {
      // 이미 처리된 요청일 수 있으므로, 다시 보내도 안전한 입장 말고는 거둔다
      for (const [i, w] of this.calls) {
        if ('join' in w.call) continue;
        this.calls.delete(i);
        w.reject(new Error('선생님 화면이 새로 열렸습니다. 화면을 보고 필요하면 다시 눌러 주세요.'));
      }
    }
    void this.report(true);
  }

  private async take(m: ToDevice): Promise<void> {
    if (m.boot < this.boot) return;
    const now = Date.now();
    this.heardAt = now;
    this.ended = false;
    if (m.boot > this.boot) this.reboot(m.boot);
    if (m.t !== undefined) {
      const trip = now - m.t;
      // 가장 빨리 다녀온 답으로 시계를 맞춘다
      if (trip >= 0 && trip <= this.bestTrip) {
        this.bestTrip = trip;
        this.offset = m.now - (m.t + trip / 2);
      }
    }
    if (m.key && !this.sharedKey) this.sharedKey = await importShared(m.key);

    const done: (() => void)[] = [];
    for (const r of m.results ?? []) {
      const w = this.calls.get(r.i);
      if (!w) continue;
      this.calls.delete(r.i);
      if (r.error) done.push(() => w.reject(new Error(r.error)));
      else {
        if ('join' in w.call) this.takeSeat(w.call.token);
        else if (w.call.act.type === 'leave') this.forget();
        done.push(w.resolve);
      }
    }
    const own = m.own && this.seat && m.own.seat === seatTag(this.seat) ? m.own : undefined;
    this.merge(m.shared, own);
    if (this.seat && m.denied === seatTag(this.seat)) this.denied = true;
    this.updateStatus();
    for (const f of done) f();
  }

  private takeSeat(seat: string | undefined): void {
    if (seat === this.seat) return;
    this.seat = seat;
    this.denied = false;
    this.mismatchSince = 0;
    this.own = new Incoming();
  }

  /** 게임 내용을 받아야 하는 화면인지. 입장권을 적는 동안에는 받지 않는다. */
  private get viewing(): boolean {
    return Boolean(this.seat || this.opt.watch);
  }

  /** 받은 조각을 합쳐 화면에 보일 내용을 만든다 */
  private merge(shared?: StreamMessage, own?: StreamMessage): void {
    const news = [shared && this.shared.take(shared), own && this.own.take(own)];
    if (news.includes('gap')) void this.report(true);
    if (!news.includes('new')) return;

    const all = this.shared.value as Record<string, Json> | null;
    if (!all || !this.viewing) return;
    let view = all;
    if (!this.opt.watch) {
      // 단계가 바뀔 때 두 조각 중 하나만 먼저 오면, 짝이 맞을 때까지 앞의 화면을 그대로 둔다
      const mine = this.own.value as Record<string, Json> | null;
      if (!mine || mine.key !== all.phaseKey) {
        this.mismatchSince ||= Date.now();
        return;
      }
      const { key: _key, ...rest } = mine;
      view = { ...all, ...rest };
    }
    this.mismatchSince = 0;
    this.view = keepSame(this.view, view);
    this.opt.onChange();
  }

  /** 지금 상태를 정하고, 바뀌었으면 화면에 알린다 */
  private updateStatus(): void {
    const now = Date.now();
    const alone = !this.channel?.relaysUp;
    let next: LinkStatus;
    if (this.outdated) next = 'outdated';
    else if (this.denied) next = 'denied';
    else if (this.ended) next = 'closed';
    else if (now - this.heardAt < (alone ? TIMING.lost / 2 : TIMING.lost)) next = 'ok';
    else if (!this.heardAt && now - this.startedAt < TIMING.lost * 0.6) next = 'connecting';
    else next = alone ? 'noRelay' : 'noHost';
    if (next === this.status) return;
    this.status = next;
    this.opt.onChange();
  }
}
