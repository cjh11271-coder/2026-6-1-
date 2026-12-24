/**
 * 계속 바뀌는 내용을 짧게 보내는 방법.
 *
 * 내용이 바뀔 때마다 번호를 붙이고, 받는 쪽이 이미 가지고 있을 내용에서 달라진 것만 보낸다.
 * 몇 초 전의 내용을 기준으로 삼기 때문에, 중간에 하나를 못 받아도 다음 것을 받으면 맞는다.
 * 기준이 되는 내용을 받는 쪽이 가지고 있지 않으면 전체를 다시 달라고 한다.
 */
import { diff, patch, type Json, type Patch } from './json.ts';

export interface StreamMessage {
  /** 몇 번째 내용인지 */
  n: number;
  /** 전체 내용 */
  f?: Json;
  /** 기준이 되는 내용의 번호와 거기서 달라진 것 */
  b?: number;
  p?: Patch;
}

/** 기준으로 삼는 내용은 적어도 이만큼 전에 보낸 것이라 이미 도착했을 것이다 */
const SETTLED_MS = 3000;
const KEEP = 40;

export class Outgoing {
  private text = '';
  private readonly past: { n: number; value: Json; at: number }[] = [];

  /** 지금까지 나온 내용의 번호. 아직 없으면 0 */
  get n(): number {
    return this.past.at(-1)?.n ?? 0;
  }

  /** 새 내용을 넣는다. 전과 같으면 false */
  update(next: unknown, now = Date.now()): boolean {
    const text = JSON.stringify(next);
    if (text === this.text) return false;
    this.text = text;
    const last = this.past.at(-1);
    const value = JSON.parse(text) as Json;
    this.past.push({ n: this.n + 1, value: last ? keepSame(last.value, value) : value, at: now });
    if (this.past.length > KEEP) this.past.shift();
    return true;
  }

  /** 받는 쪽이 have 번째 내용을 가지고 있을 때 보내야 할 것. 이미 최신이면 undefined */
  since(have: number): StreamMessage | undefined {
    const last = this.past.at(-1);
    if (!last || have >= last.n) return undefined;
    const base = this.past.find((x) => x.n === have);
    if (!base) return { n: last.n, f: last.value };
    return { n: last.n, b: base.n, p: diff(base.value, last.value) ?? undefined };
  }

  /** 여러 기기에 한꺼번에 보낼 것. 이미 도착했을 만한 내용을 기준으로 삼는다. */
  cast(now = Date.now()): StreamMessage | undefined {
    const settled = this.past.slice(0, -1).findLast((x) => now - x.at >= SETTLED_MS) ?? this.past[0];
    return settled && this.since(settled.n);
  }
}

export class Incoming {
  private readonly past = new Map<number, Json>();
  /** 몇 번째 내용까지 받았는지 */
  n = 0;
  value: Json = null;

  /** gap: 기준이 되는 내용이 없어서 읽을 수 없음. 다시 달라고 해야 한다 */
  take(m: StreamMessage): 'new' | 'old' | 'gap' {
    if (m.n <= this.n) return 'old';
    if (m.b === undefined) this.value = m.f ?? null;
    else {
      const base = this.past.get(m.b);
      if (base === undefined) return 'gap';
      this.value = m.p ? patch(base, m.p) : base;
    }
    this.n = m.n;
    this.past.set(m.n, this.value);
    if (this.past.size > KEEP) this.past.delete(this.past.keys().next().value!);
    return 'new';
  }
}

/** 내용이 같은 부분은 전에 쓰던 것을 그대로 써서, 화면이 바뀐 곳만 다시 그리게 한다 */
export function keepSame(before: Json, next: Json): Json {
  const change = diff(before, next);
  return change ? patch(before, change) : before;
}
