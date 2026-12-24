/** JSON 두 개에서 달라진 곳만 뽑아내고(diff), 다시 합친다(patch). */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface Patch {
  /** 통째로 바꿀 값 */
  v?: Json;
  /** 객체에서 달라졌거나 새로 생긴 칸 */
  o?: Record<string, Patch>;
  /** 객체에서 없어진 칸 */
  x?: string[];
  /** 배열이 짧아졌을 때의 길이 */
  n?: number;
  /** 배열에서 달라진 칸 */
  i?: Record<string, Patch>;
  /** 배열 끝에 새로 붙은 것 */
  t?: Json[];
}

const isObject = (x: Json): x is { [key: string]: Json } => typeof x === 'object' && x !== null && !Array.isArray(x);

/** 같으면 null */
export function diff(a: Json, b: Json): Patch | null {
  if (a === b) return null;
  if (Array.isArray(a) && Array.isArray(b)) {
    const p: Patch = {};
    for (let k = 0; k < Math.min(a.length, b.length); k++) {
      const d = diff(a[k], b[k]);
      if (d) (p.i ??= {})[k] = d;
    }
    if (b.length > a.length) p.t = b.slice(a.length);
    else if (b.length < a.length) p.n = b.length;
    return Object.keys(p).length ? p : null;
  }
  if (isObject(a) && isObject(b)) {
    const p: Patch = {};
    for (const key of Object.keys(b)) {
      const d = Object.hasOwn(a, key) ? diff(a[key], b[key]) : { v: b[key] };
      if (d) (p.o ??= {})[key] = d;
    }
    const gone = Object.keys(a).filter((key) => !Object.hasOwn(b, key));
    if (gone.length) p.x = gone;
    return Object.keys(p).length ? p : null;
  }
  return { v: b };
}

/** 원본은 그대로 두고 새 값을 만든다 */
export function patch(a: Json, p: Patch): Json {
  if (p.v !== undefined) return p.v;
  if (Array.isArray(a)) {
    const out = a.slice(0, p.n ?? a.length);
    for (const [k, d] of Object.entries(p.i ?? {})) out[Number(k)] = patch(a[Number(k)], d);
    return p.t ? [...out, ...p.t] : out;
  }
  if (!isObject(a)) throw new Error('합칠 수 없는 내용입니다.');
  const out = { ...a };
  for (const key of p.x ?? []) delete out[key];
  for (const [key, d] of Object.entries(p.o ?? {})) out[key] = patch(a[key] ?? null, d);
  return out;
}
