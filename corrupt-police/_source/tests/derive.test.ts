/** 화면에 보여 줄 내용을 계산하는 함수 */
import { describe, expect, it } from 'vitest';
import { formatPieces } from '../shared/rules.ts';
import type { FeedItem, TeamReport } from '../shared/types.ts';
import { clock, clueMarks, josa } from '../src/lib/derive.ts';

let nextId = 1;
const report = (round: number, station: string, claim: boolean | null): TeamReport => ({
  id: nextId++,
  round,
  by: 'p1',
  station,
  claim,
  shared: false,
  waiting: false,
});
const notice = (round: number, station: string): FeedItem => ({ id: nextId++, round, kind: 'shared', team: 'red', station });

describe('역마다 조사 기록 모으기', () => {
  it('있음은 처음 나온 라운드, 없음은 마지막으로 조사한 라운드를 보여 준다', () => {
    const marks = clueMarks([report(2, '강남', true), report(4, '강남', true), report(1, '역삼', false), report(3, '역삼', false)], []);
    expect(marks).toContainEqual({ station: '강남', state: 'yes', round: 2, shared: false });
    expect(marks).toContainEqual({ station: '역삼', state: 'no', round: 3, shared: false });
  });

  it('없음이었다가 나중에 있음이 된 것은 도둑이 그 사이에 지나간 것이므로 어긋난 기록이 아니다', () => {
    expect(clueMarks([report(1, '강남', false), report(3, '강남', true)], [])).toEqual([
      { station: '강남', state: 'yes', round: 3, shared: false },
    ]);
  });

  it('단서는 사라지지 않으므로 있음 뒤에 없음이 나오면 누군가 거짓말한 것이다', () => {
    expect(clueMarks([report(2, '강남', true), report(3, '강남', false)], [])[0].state).toBe('conflict');
    expect(clueMarks([report(2, '강남', true), report(2, '강남', false)], [])[0].state).toBe('conflict');
  });

  it('다른 팀이 공지한 단서와 우리 팀의 없음도 서로 견준다', () => {
    expect(clueMarks([report(5, '강남', false)], [notice(4, '강남')])).toEqual([
      { station: '강남', state: 'conflict', round: 5, shared: true },
    ]);
  });

  it('아직 알리지 않은 조사는 표시하지 않는다', () => {
    expect(clueMarks([report(1, '강남', null)], [])).toEqual([]);
  });
});

describe('글자 다듬기', () => {
  it('받침에 맞는 조사를 붙인다', () => {
    expect(josa('민준', '이', '가')).toBe('민준이');
    expect(josa('민수', '이', '가')).toBe('민수가');
    expect(josa('강남', '으로', '로')).toBe('강남으로');
    expect(josa('잠실', '으로', '로')).toBe('잠실로');
    expect(josa('교대', '으로', '로')).toBe('교대로');
    expect(josa('Amy', '을', '를')).toBe('Amy를');
  });

  it('남은 시간은 올림해서 0:00 이 되면 정말로 끝난 것이다', () => {
    expect(clock(300_000)).toBe('5:00');
    expect(clock(61_001)).toBe('1:02');
    expect(clock(1)).toBe('0:01');
    expect(clock(-50)).toBe('0:00');
  });

  it('나누어떨어지지 않는 피스는 소수 둘째 자리까지 적는다', () => {
    expect([2, 0, 1.5, 0.75, 1 / 3, 2 / 3].map(formatPieces)).toEqual(['2', '0', '1.5', '0.75', '0.33', '0.67']);
  });
});
