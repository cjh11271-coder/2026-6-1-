/**
 * 진행 중인 게임 한 판. 선생님의 브라우저 탭에서 돌아가며 서버 역할을 한다.
 * 시간을 재고, 봇을 움직이고, 바뀔 때마다 저장하고, 학생 기기에 알린다.
 */
import { botDecision } from '../game/bots.ts';
import { GameError, join, phaseKey, playerAct, teacherAct, tick, type Ctx, type Room } from '../game/game.ts';
import { personalView, publicView, teacherView } from '../game/views.ts';
import { after, every } from '../net/clock.ts';
import { randomBytes } from '../net/crypto.ts';
import { Host, type HostApi } from '../net/host.ts';
import type { Json } from '../net/json.ts';
import type { Call } from '../net/protocol.ts';
import type { MakeChannel } from '../net/relays.ts';
import { keepSame } from '../net/stream.ts';
import type { TeacherAction, TeacherView } from '../shared/types.ts';
import { lastAlive, markAlive, saveRoom, type Saved } from './saved.ts';

export interface TableState {
  view: TeacherView;
  /** 지금 접속해 있는 학생 id */
  online: readonly string[];
  /** 연결된 중계 서버 수와 전체 수 */
  relays: { up: number; total: number };
  /** 이 브라우저에 저장하지 못하고 있음 */
  unsaved: boolean;
  /** 다른 곳에서 같은 방 번호를 쓰고 있음 */
  clash: boolean;
}

const STEP_MS = 500;
const SAVE_MS = 300;
/** 이보다 짧게 끊겼으면 멈추지 않고 그 시간만큼만 늦춘다 */
const SHORT_GAP_MS = 20_000;

const random = (): number => {
  const [a, b] = crypto.getRandomValues(new Uint32Array(2));
  return (a * 2 ** 21 + (b >>> 11)) / 2 ** 53;
};
const token = (): string => btoa(String.fromCharCode(...randomBytes(18))).replaceAll('+', '-').replaceAll('/', '_');

export const newCtx = (): Ctx => ({ now: Date.now(), rand: random, token });

/**
 * 교사용 화면이 꺼져 있던 시간을 처리한다. 새로고침처럼 짧으면 그만큼 마감을 늦추고,
 * 길면 멈춰 두었다가 선생님이 준비되면 다시 시작하게 한다.
 */
export function absorbGap(room: Room, from: number, now: number): void {
  if (room.endsAt === null || now <= from) return;
  if (now - from <= SHORT_GAP_MS) room.endsAt += now - from;
  else {
    room.pausedLeft = Math.max(15_000, room.endsAt - from);
    room.endsAt = null;
    room.paused = true;
  }
  room.version++;
}

export class Table {
  readonly code: string;
  private readonly room: Room;
  private readonly host: Host;
  private state: TableState;
  private readonly listeners = new Set<() => void>();
  private readonly stops: (() => void)[] = [];
  private saving: (() => void) | null = null;
  private lastStep = Date.now();
  private lastAliveAt = 0;
  private shownVersion = 0;
  private closed = false;

  constructor(
    private readonly saved: Saved,
    connect: MakeChannel,
    /** 같은 방을 다른 곳에서 새로 열었을 때 */
    onReplaced: () => void,
  ) {
    this.room = saved.room;
    this.code = saved.room.code;
    absorbGap(this.room, lastAlive(saved), Date.now());
    // 다른 컴퓨터의 시계가 느리더라도 늘 커지게 한다
    saved.boot = Math.max(Date.now(), saved.boot + 1);
    this.host = new Host(this.code, saved.keys, saved.boot, saved.handled, this.api(), {
      onChange: () => this.publish(),
      onReplaced,
      onClash: () => this.setClash(),
    }, connect);
    this.state = {
      view: JSON.parse(JSON.stringify(teacherView(this.room))) as TeacherView,
      online: [],
      relays: { up: 0, total: 0 },
      unsaved: !this.save(),
      clash: false,
    };
    void this.host.start().then(() => this.publish());
    this.stops.push(every(STEP_MS, () => this.step()));
  }

  readonly getState = (): TableState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** 선생님의 조작. 할 수 없으면 GameError 를 던진다. */
  act(action: TeacherAction): void {
    teacherAct(this.room, action, newCtx());
    this.changed();
  }

  /** 그 학생의 화면을 여는 데 쓰는 접속 정보 */
  seatOf(id: string): string | undefined {
    return this.room.players.find((p) => p.id === id)?.token;
  }

  /** 학생이 한 명이라도 들어와 있는 게임이 끝나지 않았는지. 창을 닫기 전에 묻는 데 쓴다. */
  get busy(): boolean {
    return this.room.phase !== 'result' && this.room.players.some((p) => !p.bot);
  }

  /** 저장 파일에 담을 내용 */
  export(): Saved {
    this.save();
    return this.saved;
  }

  save(): boolean {
    this.saving?.();
    this.saving = null;
    this.saved.savedAt = Date.now();
    return saveRoom(this.saved);
  }

  /** 저장하고 멈춘다. 다시 열면 이어진다. */
  close(): void {
    if (this.closed) return;
    this.save();
    markAlive(this.code);
    this.stop();
    this.host.close();
  }

  /** 저장하지 않고 멈춘다. 다른 곳에서 이미 이어서 하고 있을 때 쓴다. */
  abandon(): void {
    if (this.closed) return;
    this.stop();
    this.host.close();
  }

  /** 방을 지울 때: 학생들에게 끝났다고 알린다 */
  end(): void {
    if (this.closed) return;
    this.stop();
    void this.host.end();
  }

  private stop(): void {
    this.closed = true;
    this.saving?.();
    this.saving = null;
    for (const stop of this.stops) stop();
  }

  // ───── 진행 ─────

  private step(): void {
    const now = Date.now();
    const before = this.room.version;
    // 컴퓨터가 잠들었다 깨어났으면 그 시간은 빼 준다
    if (now - this.lastStep > STEP_MS + 3000) absorbGap(this.room, this.lastStep, now);
    this.lastStep = now;
    if (now - this.lastAliveAt > 2000) {
      this.lastAliveAt = now;
      markAlive(this.code);
    }
    const ctx = newCtx();
    tick(this.room, ctx);
    if (!this.room.paused) this.moveBots(ctx);
    if (this.room.version !== before) this.changed();
    else this.publish();
  }

  private moveBots(ctx: Ctx): void {
    for (const p of this.room.players) {
      if (!p.bot || p.botNextAt > ctx.now) continue;
      const action = botDecision(this.room, p, ctx);
      if (!action) continue;
      p.botNextAt = ctx.now + 900 + ctx.rand() * 1600;
      try {
        playerAct(this.room, p.id, action, ctx);
      } catch (e) {
        if (!(e instanceof GameError)) throw e;
      }
    }
  }

  private changed(): void {
    this.saving ??= after(SAVE_MS, () => {
      this.saving = null;
      const unsaved = !this.save();
      if (unsaved !== this.state.unsaved) this.setState({ unsaved });
    });
    this.host.changed();
    this.publish();
  }

  // ───── 화면에 알리기 ─────

  private setState(part: Partial<TableState>): void {
    this.state = { ...this.state, ...part };
    for (const listener of this.listeners) listener();
  }

  private readonly setClash = () => {
    if (!this.state.clash) this.setState({ clash: true });
  };

  private publish(): void {
    if (this.closed) return;
    const seats = this.host.online();
    const online = this.room.players.filter((p) => p.bot || seats.has(p.token)).map((p) => p.id);
    // 게임의 내용은 자리에서 바로 고쳐지므로, 화면에는 복사본을 주되 그대로인 부분은 전의 것을 쓴다
    const { view, online: was, relays } = this.state;
    const now = { view, online: was, relays } as unknown as Json;
    const fresh = this.room.version !== this.shownVersion;
    this.shownVersion = this.room.version;
    const next = keepSame(now, {
      view: fresh ? (JSON.parse(JSON.stringify(teacherView(this.room))) as Json) : (view as unknown as Json),
      online,
      relays: { up: this.host.relaysUp, total: this.host.relaysTotal },
    });
    if (next !== now) this.setState(next as unknown as Partial<TableState>);
  }

  // ───── 학생 기기의 요청 ─────

  private api(): HostApi {
    const playerOf = (seat: string | undefined) => (seat ? this.room.players.find((p) => p.token === seat) : undefined);
    return {
      shared: () => publicView(this.room),
      own: (seat) => {
        const p = playerOf(seat);
        return p ? { key: phaseKey(this.room), ...personalView(this.room, p) } : null;
      },
      call: (seat, call: Call) => {
        const ctx = newCtx();
        if ('join' in call) {
          if (typeof call.token !== 'string' || !/^[\w-]{20,40}$/.test(call.token)) {
            throw new GameError('입장하지 못했습니다. 화면을 새로 고치고 다시 해 주세요.');
          }
          // 답을 못 받은 기기가 같은 자리로 다시 물어보면 이미 입장한 것으로 답한다
          if (!playerOf(call.token)) join(this.room, call.join, { ...ctx, token: () => call.token });
          this.changed();
          return;
        }
        const p = playerOf(seat);
        if (!p) throw new GameError('접속 정보가 바뀌었습니다. 다시 입장해 주세요.');
        playerAct(this.room, p.id, call.act, ctx);
        this.changed();
      },
      reason: (e) => {
        if (e instanceof GameError) return e.message;
        console.error(e);
        return '요청을 처리하지 못했습니다. 다시 해 주세요.';
      },
    };
  }
}
