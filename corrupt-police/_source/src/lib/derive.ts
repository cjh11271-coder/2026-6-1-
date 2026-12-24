/** 선생님 화면에서 받은 내용으로 화면에 필요한 것을 계산하는 함수들 */
import type { StationId } from '../../shared/board.ts';
import { teamName } from '../../shared/rules.ts';
import type { FeedItem, PublicPlayer, PublicView, TeamId, TeamReport } from '../../shared/types.ts';
import type { ClueMark, Token } from '../board/Board.tsx';

/**
 * 역마다 조사 기록을 하나의 표시로 모은다.
 *
 * 단서는 한 번 생기면 사라지지 않으므로, "있음"이 나온 역에서 같은 라운드나 그 뒤에
 * "없음"이 나왔다면 둘 중 하나는 거짓말이다. 이런 역은 conflict 로 표시한다.
 */
export function clueMarks(reports: readonly TeamReport[], feed: readonly FeedItem[]): ClueMark[] {
  const at = new Map<StationId, { yes: number[]; no: number[]; shared: boolean }>();
  const entry = (s: StationId) => {
    if (!at.has(s)) at.set(s, { yes: [], no: [], shared: false });
    return at.get(s)!;
  };
  for (const r of reports) {
    if (r.claim === true) entry(r.station).yes.push(r.round);
    if (r.claim === false) entry(r.station).no.push(r.round);
  }
  for (const f of feed) {
    if (f.kind !== 'shared') continue;
    const e = entry(f.station);
    e.yes.push(f.round);
    e.shared = true;
  }
  return [...at].map(([station, { yes, no, shared }]) => {
    const firstYes = Math.min(...yes);
    const lastNo = Math.max(...no);
    if (!yes.length) return { station, state: 'no', round: lastNo, shared };
    if (no.length && lastNo >= firstYes) return { station, state: 'conflict', round: lastNo, shared };
    return { station, state: 'yes', round: firstYes, shared };
  });
}

/** 판에 놓을 경찰 말 */
export function copTokens(players: readonly PublicPlayer[], meId?: string): Token[] {
  return players
    .filter((p) => p.pos && p.team)
    .map((p) => ({ id: p.id, name: p.name, station: p.pos!, team: p.team, me: p.id === meId }));
}

/** 이번 라운드에 체포에 실패한 역 */
export const failedArrests = (view: PublicView): StationId[] => [
  ...new Set(
    view.feed.flatMap((f) => (f.kind === 'arrestFailed' && f.round === view.round && view.phase !== 'result' ? [f.station] : [])),
  ),
];

export const nameOf = (view: PublicView, id: string): string =>
  view.players.find((p) => p.id === id)?.name ?? '(나간 학생)';

export const membersOf = (view: PublicView, team: TeamId): PublicPlayer[] => view.players.filter((p) => p.team === team);

/** 지금 하고 있는 일을 짧게 */
export function phaseTitle(view: PublicView): string {
  switch (view.phase) {
    case 'lobby':
      return '입장 대기';
    case 'draw':
      return '신분 추첨';
    case 'placeCops':
      return '경찰 말 배치';
    case 'placeThieves':
      return '도둑 말 배치';
    case 'thieves':
      return '도둑 이동';
    case 'cops':
      return view.activeTeams.length === 1 ? `${teamName(view.activeTeams[0])} 행동` : '경찰 행동';
    case 'roundEnd':
      return `${view.round}라운드 끝`;
    case 'vote':
      return '부패 경찰 투표';
    case 'result':
      return '결과 발표';
  }
}

/** 받침이 있으면 앞의 조사를, 없으면 뒤의 조사를 붙인다. 예: josa('민수', '이', '가') → '민수가' */
export function josa(word: string, withFinal: string, without: string): string {
  const last = word.charCodeAt(word.length - 1);
  const hangul = last >= 0xac00 && last <= 0xd7a3;
  const final = hangul ? (last - 0xac00) % 28 : 0;
  // '로'는 ㄹ 받침 뒤에서도 '으' 없이 쓴다
  const has = withFinal === '으로' ? final !== 0 && final !== 8 : final !== 0;
  return word + (has ? withFinal : without);
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
