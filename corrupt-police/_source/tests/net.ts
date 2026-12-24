/** 시험용 가짜 인터넷. 메시지를 늦추고, 잃어버리고, 두 번 보내고, 순서를 뒤섞는다. */
import type { MakeChannel, OnMessage } from '../net/relays.ts';
import { TIMING } from '../net/protocol.ts';

/** 시험이 빨리 끝나도록 모든 간격을 줄인다 */
export function hurry(times = 20): void {
  for (const key of Object.keys(TIMING) as (keyof typeof TIMING)[]) TIMING[key] = Math.round(TIMING[key] / times);
}

export interface Weather {
  /** 잃어버릴 확률 */
  loss: number;
  /** 두 번 올 확률 */
  twice: number;
  /** 걸리는 시간 (밀리초) */
  delay: [number, number];
}

interface Party {
  topics: readonly string[];
  onMessage: OnMessage;
  onChange: () => void;
  open: boolean;
}

export class FakeNet {
  readonly parties = new Set<Party>();
  /** 지나간 모든 메시지. 중계 서버가 볼 수 있는 전부다. */
  readonly traffic: { topic: string; data: Uint8Array }[] = [];
  private up = true;

  constructor(
    public weather: Weather = { loss: 0, twice: 0, delay: [0, 3] },
    private readonly rand: () => number = Math.random,
  ) {}

  /** 중계 서버를 껐다 켠다 */
  power(on: boolean): void {
    this.up = on;
    for (const p of this.parties) if (p.open) p.onChange();
  }

  readonly connect: MakeChannel = (topics, onMessage, onChange) => {
    const party: Party = { topics, onMessage, onChange, open: false };
    this.parties.add(party);
    const net = this;
    return {
      openRelays() {
        if (party.open) return;
        party.open = true;
        setTimeout(onChange, 2);
      },
      get relaysUp() {
        return party.open && net.up ? 1 : 0;
      },
      relaysTotal: 1,
      send(topic, data) {
        if (!party.open || !net.up) return;
        net.traffic.push({ topic, data });
        for (const other of net.parties) if (other !== party && other.topics.includes(topic)) net.carry(other, topic, data);
      },
      close() {
        party.open = false;
        net.parties.delete(party);
      },
    };
  };

  private carry(to: Party, topic: string, data: Uint8Array): void {
    const { loss, twice, delay } = this.weather;
    for (let i = this.rand() < twice ? 2 : 1; i > 0; i--) {
      if (this.rand() < loss) continue;
      setTimeout(() => to.open && this.up && to.onMessage(topic, data.slice(), 'relay'), delay[0] + this.rand() * (delay[1] - delay[0]));
    }
  }
}

/** 조건이 맞을 때까지 기다린다 */
export async function until(what: string, ok: () => boolean, ms = 6000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`기다려도 되지 않음: ${what}`);
    await new Promise((r) => setTimeout(r, 4));
  }
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
