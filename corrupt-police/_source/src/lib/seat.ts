import type { Route } from './route.ts';
import { local, tab } from './storage.ts';

/** 학생이 어느 방에 누구로 들어와 있는지 */
export interface Seat {
  code: string;
  /** 자기 자리임을 증명하는 비밀 값 */
  token: string;
  /** 입장한 때 */
  at: number;
}

const KEY = 'corrupt-police.seat';
/** 선생님 브라우저에 방이 남아 있는 기간과 같다 */
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 저장된 자리를 찾는다.
 * 선생님이 학생 대신 연 화면은 그 탭에서만 쓰고, 원래 저장된 자리는 건드리지 않는다.
 */
export function loadSeat(route: Route): Seat | null {
  if (route.seat) {
    const seat = { ...route.seat, at: Date.now() };
    tab.set(KEY, seat);
    return seat;
  }
  const seat = tab.get<Seat>(KEY) ?? local.get<Seat>(KEY);
  if (!seat?.token || !seat.code || !(Date.now() - seat.at < KEEP_MS)) return null;
  // 다른 방의 QR 코드를 찍고 들어왔으면 새로 입장한다
  return route.room && route.room !== seat.code ? null : seat;
}

export function saveSeat(code: string, token: string): Seat {
  const seat = { code, token, at: Date.now() };
  tab.remove(KEY);
  // 저장소가 막혀 있으면 적어도 이 탭에서는 이어지게 한다
  if (!local.set(KEY, seat)) tab.set(KEY, seat);
  return seat;
}

export const clearSeat = (): void => {
  if (tab.get(KEY)) tab.remove(KEY);
  else local.remove(KEY);
};
