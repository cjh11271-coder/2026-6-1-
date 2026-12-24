/** 시험용 교실: 가짜 인터넷 위에 선생님 화면(Host) 하나와 학생 기기(Device) 여럿을 연다 */
import { afterEach } from 'vitest';
import { createRoom, GameError, join, phaseKey, playerAct, teacherAct, type Room } from '../game/game.ts';
import { personalView, playerView, publicView } from '../game/views.ts';
import { newHostKeys, type HostKeys } from '../net/crypto.ts';
import { Device } from '../net/device.ts';
import { Host } from '../net/host.ts';
import type { PlayerView, Settings } from '../shared/types.ts';
import { makeCtx } from './helpers.ts';
import { FakeNet, hurry, type Weather } from './net.ts';

hurry(20);

export const CLEAR: Weather = { loss: 0, twice: 0, delay: [0, 3] };
export const STORM: Weather = { loss: 0.3, twice: 0.3, delay: [0, 40] };

export const open: { close(): void }[] = [];
afterEach(() => {
  for (const x of open.splice(0)) x.close();
});

export class Classroom {
  readonly ctx = makeCtx(Math.floor(Math.random() * 1e9));
  readonly net: FakeNet;
  room: Room;
  keys!: HostKeys;
  host!: Host;
  boot = 1;
  /** 엔진까지 간 요청 수 */
  handled = 0;
  /** 엔진까지 간 요청마다 부른다 */
  onHandled: () => void = () => undefined;
  /** 기기마다 마지막으로 처리한 요청의 번호 */
  last: Record<string, number> = {};
  replaced = 0;
  clashes = 0;

  private constructor(weather: Weather, settings: Partial<Settings>) {
    this.net = new FakeNet(weather);
    this.room = createRoom('1234', settings, this.ctx);
  }

  static async open(weather = CLEAR, settings: Partial<Settings> = {}): Promise<Classroom> {
    const c = new Classroom(weather, settings);
    c.keys = await newHostKeys();
    await c.startHost();
    return c;
  }

  async startHost(): Promise<Host> {
    const playerOf = (seat?: string) => (seat ? this.room.players.find((p) => p.token === seat) : undefined);
    this.host = new Host(
      this.room.code,
      this.keys,
      this.boot++,
      this.last,
      {
        shared: () => publicView(this.room),
        own: (seat) => {
          const p = playerOf(seat);
          return p ? { key: phaseKey(this.room), ...personalView(this.room, p) } : null;
        },
        call: (seat, call) => {
          this.handled++;
          if ('join' in call) {
            if (!playerOf(call.token)) join(this.room, call.join, { ...this.ctx, token: () => call.token });
            this.host.changed();
            return;
          }
          const p = playerOf(seat);
          if (!p) throw new GameError('자리가 없습니다.');
          playerAct(this.room, p.id, call.act, this.ctx);
          this.host.changed();
          this.onHandled();
        },
        reason: (e) => (e as Error).message,
      },
      { onChange: () => undefined, onReplaced: () => this.replaced++, onClash: () => this.clashes++ },
      this.net.connect,
    );
    open.push(this.host);
    await this.host.start();
    return this.host;
  }

  /** 저장했다가 다시 읽은 것처럼 새로 연다 */
  async reopen(): Promise<void> {
    const kept = JSON.stringify([this.room, this.last]);
    this.host.close();
    [this.room, this.last] = JSON.parse(kept) as [Room, Record<string, number>];
    await this.startHost();
  }

  device(opt: { seat?: string; watch?: boolean; code?: string } = {}): Device {
    const d = new Device({ code: opt.code ?? '1234', seat: opt.seat, watch: opt.watch, connect: this.net.connect, onChange: () => undefined });
    open.push(d);
    return d;
  }

  /** 안 되면 다시 누르는 학생 */
  async student(name: string): Promise<{ d: Device; seat: string }> {
    const d = this.device();
    for (let tries = 1; ; tries++) {
      try {
        return { d, seat: await d.join(name) };
      } catch (e) {
        if (tries > 3 || !(e as Error).message.includes('전하지 못했습니다')) throw e;
      }
    }
  }

  teach(a: Parameters<typeof teacherAct>[1]): void {
    teacherAct(this.room, a, this.ctx);
    this.host.changed();
  }
  next(): void {
    this.teach({ type: 'advance', key: phaseKey(this.room) });
  }
  playerView(seat: string): unknown {
    return JSON.parse(JSON.stringify(playerView(this.room, this.room.players.find((p) => p.token === seat)!)));
  }
}

export const viewOf = (d: Device) => d.view as unknown as PlayerView;
