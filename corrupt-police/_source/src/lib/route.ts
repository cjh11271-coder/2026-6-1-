/**
 * 화면의 주소. 파일만 올려 두는 곳이라 /play 같은 주소를 쓸 수 없으므로 # 뒤로 화면을 나눈다.
 *
 *   …/corrupt-police/             첫 화면
 *   …/corrupt-police/?room=1234   학생 입장 (QR 코드)
 *   …#/play                       학생
 *   …#/play?seat=1234.자리        선생님이 대신 연 학생 화면
 *   …#/teacher?room=1234          교사용
 *   …#/tv?room=1234               TV
 */
import { useMemo, useSyncExternalStore } from 'react';

export interface Route {
  page: 'home' | 'play' | 'teacher' | 'tv';
  /** 방 번호. 없으면 빈 문자열 */
  room: string;
  /** 선생님이 대신 연 학생 화면의 자리 */
  seat: { code: string; token: string } | null;
}

export const digits = (text: string): string => text.replace(/\D/g, '').slice(0, 4);

export function parseRoute(search: string, hash: string): Route {
  const [name, query] = hash.replace(/^#\/?/, '').split('?');
  const after = new URLSearchParams(query);
  const room = digits(after.get('room') ?? new URLSearchParams(search).get('room') ?? '');
  const seat = after.get('seat')?.match(/^(\d{4})\.([\w-]{20,40})$/);
  return {
    page: name === 'play' || name === 'teacher' || name === 'tv' ? name : room ? 'play' : 'home',
    room,
    seat: seat ? { code: seat[1], token: seat[2] } : null,
  };
}

// ───── 링크 ─────

const folder = (): string => location.pathname.replace(/index\.html$/, '');
/** 개발할 때 붙인 중계 서버 주소는 다른 화면으로 가도 따라가게 한다 */
const relay = (): string[] => {
  const value = new URLSearchParams(location.search).get('relay');
  return value ? [`relay=${value}`] : [];
};
const linkTo = (hash: string): string => [folder(), ...relay()].join('?') + hash;

export const homeLink = (): string => linkTo('#/');
export const playLink = (): string => linkTo('#/play');
export const teacherLink = (code?: string): string => linkTo(code ? `#/teacher?room=${code}` : '#/teacher');
export const tvLink = (code?: string): string => linkTo(code ? `#/tv?room=${code}` : '#/tv');
export const seatLink = (code: string, token: string): string => linkTo(`#/play?seat=${code}.${token}`);

/** 학생이 QR 코드로 들어오는 주소 */
export const joinUrl = (code: string): string => `${location.origin}${folder()}?${[`room=${code}`, ...relay()].join('&')}`;
/** 화면에 적어 줄 주소 */
export const plainSite = (): string => (location.host + folder()).replace(/\/$/, '');

// ───── 이동 ─────

const MOVED = 'corrupt-police.moved';

export function go(url: string, opt: { replace?: boolean } = {}): void {
  if (opt.replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  window.dispatchEvent(new Event(MOVED));
}

function subscribe(listener: () => void): () => void {
  const events = ['hashchange', 'popstate', MOVED];
  for (const e of events) window.addEventListener(e, listener);
  return () => {
    for (const e of events) window.removeEventListener(e, listener);
  };
}

export function useRoute(): Route {
  const search = useSyncExternalStore(subscribe, () => location.search);
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return useMemo(() => parseRoute(search, hash), [search, hash]);
}
