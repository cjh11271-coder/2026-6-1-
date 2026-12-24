import type { Settings, TeamId } from './types.ts';

export const TEAMS: readonly { id: TeamId; name: string }[] = [
  { id: 'red', name: '레드팀' },
  { id: 'blue', name: '블루팀' },
  { id: 'green', name: '그린팀' },
  { id: 'purple', name: '퍼플팀' },
];

export const teamName = (id: TeamId): string => TEAMS.find((t) => t.id === id)!.name;

/** 원작 규칙 그대로. 인원만 학급에 맞춰 도둑 3, 부패 경찰 3, 4팀 */
export const ORIGINAL_SETTINGS: Settings = {
  thieves: 3,
  corrupt: 3,
  teams: 4,
  rounds: 15,
  pieces: 28,
  target: 12,
  actionsPerCop: 2,
  placeSeconds: 180,
  thiefSeconds: 180,
  copSeconds: 300,
  turnMode: 'sequential',
  arrestReward: 'all',
  autoNext: 0,
};

/** 규칙은 같고 시간만 줄인 수업용 설정 */
export const CLASS_SETTINGS: Settings = {
  ...ORIGINAL_SETTINGS,
  placeSeconds: 90,
  thiefSeconds: 60,
  copSeconds: 120,
  turnMode: 'simultaneous',
};

export const SETTING_LIMITS: Record<
  Exclude<keyof Settings, 'turnMode' | 'arrestReward'>,
  { min: number; max: number }
> = {
  thieves: { min: 1, max: 5 },
  corrupt: { min: 0, max: 4 },
  teams: { min: 2, max: 4 },
  rounds: { min: 3, max: 20 },
  pieces: { min: 5, max: 45 },
  target: { min: 3, max: 40 },
  actionsPerCop: { min: 1, max: 3 },
  placeSeconds: { min: 30, max: 600 },
  thiefSeconds: { min: 20, max: 600 },
  copSeconds: { min: 30, max: 900 },
  autoNext: { min: 0, max: 300 },
};

/** 일반 경찰 권장 인원 */
export const POLICE_RANGE = { min: 13, max: 15 };

export interface Composition {
  total: number;
  thieves: number;
  corrupt: number;
  police: number;
  cops: number;
  teamSizes: number[];
  /** 시작할 수 없는 이유 */
  error: string | null;
  /** 시작은 되지만 알려 줄 점 */
  notice: string | null;
}

export function composition(total: number, s: Settings): Composition {
  const cops = Math.max(0, total - s.thieves);
  const police = Math.max(0, cops - s.corrupt);
  const base = Math.floor(cops / s.teams);
  const extra = cops % s.teams;
  const teamSizes = Array.from({ length: s.teams }, (_, i) => base + (i < extra ? 1 : 0));

  let error: string | null = null;
  if (s.corrupt > s.teams) error = '부패 경찰은 한 팀에 1명까지라서 팀 수보다 많을 수 없습니다.';
  else if (base < 2) error = `경찰이 한 팀에 2명 이상 되려면 ${s.thieves + s.teams * 2}명이 필요합니다. 지금은 ${total}명입니다.`;
  else if (police < 1) error = '일반 경찰이 1명 이상 있어야 합니다.';

  let notice: string | null = null;
  const min = s.thieves + s.corrupt + POLICE_RANGE.min;
  const max = s.thieves + s.corrupt + POLICE_RANGE.max;
  if (!error && (total < min || total > max)) {
    notice = `권장 인원은 ${min}~${max}명입니다. 지금 인원으로도 시작할 수 있습니다.`;
  }
  return { total, thieves: s.thieves, corrupt: s.corrupt, police, cops, teamSizes, error, notice };
}

/** 모든 시간을 끝까지 쓸 때 걸리는 시간(분) */
export function maxMinutes(s: Settings): number {
  const turns = s.turnMode === 'sequential' ? s.teams : 1;
  return Math.round((s.placeSeconds * 2 + s.rounds * (s.thiefSeconds + s.copSeconds * turns)) / 60);
}

/** 도둑의 피스 수를 공개하는 라운드인지 (5라운드마다, 마지막 라운드 제외) */
export const isReportRound = (round: number, s: Settings): boolean =>
  round > 0 && round % 5 === 0 && round < s.rounds;

/** 이 라운드부터 다른 팀과 대화할 수 없다 (15라운드 게임이면 14라운드) */
export const silentFrom = (s: Settings): number => Math.max(1, s.rounds - 1);

export function turnOrderFor(round: number, teams: readonly TeamId[]): TeamId[] {
  const shift = Math.max(0, round - 1) % teams.length;
  return teams.map((_, i) => teams[(i + shift) % teams.length]);
}

export const NAME_MAX = 8;

export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFC')
    .replace(/[\p{C}\p{Z}\s]+/gu, ' ')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
}

/** 피스 수 표기. 나누어떨어지지 않으면 소수 둘째 자리까지 (0.75, 0.33) */
export const formatPieces = (n: number): string => String(Math.round(n * 100) / 100);
