import { local, tab } from './storage.ts';

/** 학생이 어느 방에 누구로 들어와 있는지 */
export interface Seat {
  token: string;
  code: string;
}

const KEY = 'corrupt-police.seat';

/**
 * 저장된 자리를 찾는다.
 * 선생님이 학생 대신 연 화면(#seat=…)은 그 탭에서만 쓰고, 원래 저장된 자리는 건드리지 않는다.
 */
export function loadSeat(): Seat | null {
  const opened = location.hash.match(/^#seat=((\d{4})\.[\w-]+)$/);
  if (opened) {
    const seat = { token: opened[1], code: opened[2] };
    tab.set(KEY, seat);
    history.replaceState(null, '', location.pathname);
    return seat;
  }
  const seat = tab.get<Seat>(KEY) ?? local.get<Seat>(KEY);
  if (!seat?.token) return null;
  // 다른 방의 QR 코드를 찍고 들어왔으면 새로 입장한다
  const code = codeFromUrl();
  return code && code !== seat.code ? null : seat;
}

export const saveSeat = (seat: Seat): void => {
  tab.remove(KEY);
  // 저장소가 막혀 있으면 적어도 이 탭에서는 이어지게 한다
  if (!local.set(KEY, seat)) tab.set(KEY, seat);
};

export const clearSeat = (): void => {
  if (tab.get(KEY)) tab.remove(KEY);
  else local.remove(KEY);
};

export const codeFromUrl = (): string => new URLSearchParams(location.search).get('code')?.replace(/\D/g, '').slice(0, 4) ?? '';
