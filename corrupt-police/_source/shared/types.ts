import type { StationId } from './board.ts';

export type TeamId = 'red' | 'blue' | 'green' | 'purple';
export type Role = 'thief' | 'corrupt' | 'police';

export type Phase =
  | 'lobby' // 입장 대기
  | 'draw' // 신분 추첨
  | 'placeCops' // 경찰 말 배치
  | 'placeThieves' // 도둑 말 배치
  | 'thieves' // 도둑 이동
  | 'cops' // 경찰 행동
  | 'roundEnd' // 라운드 사이 (자유 대화)
  | 'vote' // 부패 경찰 투표
  | 'result'; // 결과 공개

export interface Settings {
  thieves: number;
  corrupt: number;
  teams: number;
  rounds: number;
  /** 숨겨진 피스 수 */
  pieces: number;
  /** 도둑이 모으면 게임이 끝나는 피스 수 */
  target: number;
  /** 경찰 1명이 한 라운드에 하는 행동 수 */
  actionsPerCop: number;
  placeSeconds: number;
  thiefSeconds: number;
  copSeconds: number;
  /** sequential: 팀 순서대로 / simultaneous: 모든 팀 동시에 */
  turnMode: 'sequential' | 'simultaneous';
  /** 도둑 체포 피스를 받는 사람. all: 모든 일반 경찰 / team: 체포한 팀의 일반 경찰 */
  arrestReward: 'all' | 'team';
  /** 라운드가 끝나고 자동으로 다음 라운드를 시작할 때까지의 초. 0이면 선생님이 직접 시작 */
  autoNext: number;
}

export type OverReason = 'target' | 'allArrested' | 'rounds' | 'teacher';

export type FeedItem = { id: number; round: number } & (
  | { kind: 'thieves'; names: string[] }
  | { kind: 'round' }
  | { kind: 'silence' }
  | { kind: 'arrest'; by: string; team: TeamId; station: StationId; caught: string[] }
  | { kind: 'arrestFailed'; by: string; team: TeamId; station: StationId }
  | { kind: 'shared'; team: TeamId; station: StationId }
  | { kind: 'report'; total: number }
  | { kind: 'over'; reason: OverReason }
);

/** 모두에게 공개되는 학생 정보 */
export interface PublicPlayer {
  id: string;
  name: string;
  bot: boolean;
  /** 추첨이 끝난 뒤에만 채워진다 */
  team: TeamId | null;
  isThief: boolean;
  arrested: boolean;
  /** 경찰 말의 위치. 배치가 끝난 뒤 공개 */
  pos: StationId | null;
  /** 지금 단계에서 할 일을 마쳤는지 */
  done: boolean;
  actionsLeft: number;
}

export interface VoteProgress {
  team: TeamId;
  voted: number;
  total: number;
  counted: boolean;
  runoff: boolean;
}

export interface TeamVerdict {
  team: TeamId;
  /** 득표. key 는 학생 id 또는 'none' */
  tally: Record<string, number>;
  accused: string | null;
  corrupt: string | null;
  correct: boolean;
}

export interface Score {
  id: string;
  role: Role;
  team: TeamId | null;
  pieces: number;
  notes: string[];
}

export interface LieRecord {
  round: number;
  by: string;
  station: StationId;
  found: boolean;
  claim: boolean;
}

export interface FinalResult {
  total: number;
  tribute: number;
  scores: Score[];
  roles: Record<string, Role>;
  trails: { id: string; round: number; path: StationId[] }[];
  pieces: { station: StationId; takenBy: string | null; round: number | null }[];
  lies: LieRecord[];
}

export interface ResultView {
  step: number;
  steps: number;
  verdicts: TeamVerdict[];
  final: FinalResult | null;
}

export interface PublicView {
  code: string;
  phase: Phase;
  /** 단계가 바뀔 때마다 달라지는 값. 화면 전환과 중복 클릭 방지에 쓴다 */
  phaseKey: string;
  round: number;
  settings: Settings;
  endsAt: number | null;
  /** 일시정지 중이면 남은 밀리초 */
  pausedLeft: number | null;
  paused: boolean;
  turnOrder: TeamId[];
  activeTeams: TeamId[];
  players: PublicPlayer[];
  feed: FeedItem[];
  /** 5·10라운드가 끝날 때 공개된 도둑의 피스 수 */
  lastReport: { round: number; total: number } | null;
  /** 다른 팀과 대화할 수 없는 때인지 */
  silent: boolean;
  over: { reason: OverReason; round: number } | null;
  votes: VoteProgress[];
  result: ResultView | null;
}

export interface TeamReport {
  id: number;
  round: number;
  by: string;
  station: StationId;
  /** 팀에게 말한 내용. null 이면 알리지 않음 */
  claim: boolean | null;
  shared: boolean;
  /** 조사한 학생이 아직 결과를 알리지 않아 기다리는 중 */
  waiting: boolean;
}

export interface OwnInvestigation extends TeamReport {
  /** 실제 결과. 조사한 본인에게만 보인다 */
  found: boolean;
  /** 보고와 공유 여부 결정까지 끝났는지 */
  closed: boolean;
}

export interface ThiefInfo {
  id: string;
  pos: StationId | null;
  pieces: number;
  done: boolean;
  draft: StationId[];
}

export interface PlayerView extends PublicView {
  me: {
    id: string;
    name: string;
    role: Role | null;
    team: TeamId | null;
    sawCard: boolean;
    pos: StationId | null;
    done: boolean;
    actionsLeft: number;
    arrested: boolean;
    vote: string | null;
    /** 투표할 수 있는 대상 (학생 id 또는 'none') */
    ballot: string[];
    /** 같은 편의 정체. 도둑: 다른 도둑과 부패 경찰 / 부패 경찰: 다른 부패 경찰 / 일반 경찰: 비어 있음 */
    allies: { id: string; role: Role }[];
    investigations: OwnInvestigation[];
    /** 아직 보고하거나 공유 여부를 정하지 않은 조사 */
    pendingId: number | null;
  };
  /** 경찰에게만. 우리 팀이 알고 있는 내용 */
  team: {
    /** 배치 중인 우리 팀 말 */
    placing: { id: string; pos: StationId | null; done: boolean }[];
    reports: TeamReport[];
  } | null;
  /** 체포되지 않은 도둑에게만 */
  thief: {
    thieves: ThiefInfo[];
    pieces: { station: StationId; taken: boolean }[];
    total: number;
    /** 도둑들이 지나간 역 = 단서가 남은 역 */
    visited: StationId[];
  } | null;
  /** 부패 경찰에게만. 도둑 이동이 끝날 때마다 들어오는 무전 */
  radio: { round: number; spots: { id: string; station: StationId }[] } | null;
}

export interface TeacherView extends PublicView {
  rejoinOpen: Record<string, boolean>;
  secret: {
    roles: Record<string, Role>;
    teams: Record<string, TeamId>;
    sawCard: string[];
    positions: Record<string, StationId>;
    thieves: ThiefInfo[];
    pieces: { station: StationId; taken: boolean }[];
    total: number;
    visited: StationId[];
    investigations: { id: number; round: number; by: string; station: StationId; found: boolean; claim: boolean | null; shared: boolean }[];
    votes: Record<string, string>;
  };
}

export type PlayerAction =
  | { type: 'leave' }
  | { type: 'sawCard' }
  | { type: 'place'; station: StationId }
  | { type: 'confirmPlace' }
  | { type: 'unconfirmPlace' }
  | { type: 'draft'; path: StationId[] }
  | { type: 'move'; path: StationId[] }
  | { type: 'act'; action: 'investigate' | 'arrest'; station: StationId }
  | { type: 'report'; id: number; claim: boolean }
  | { type: 'share'; id: number; share: boolean }
  | { type: 'endTurn' }
  | { type: 'vote'; target: string };

export type TeacherAction =
  | { type: 'settings'; settings: Partial<Settings> }
  | { type: 'addBots'; count: number }
  | { type: 'removeBots' }
  | { type: 'kick'; id: string }
  | { type: 'rename'; id: string; name: string }
  | { type: 'allowRejoin'; id: string }
  | { type: 'skip'; id: string }
  | { type: 'swap'; a: string; b: string }
  | { type: 'redraw' }
  | { type: 'advance'; key: string }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'addTime'; seconds: number }
  | { type: 'endGame' }
  | { type: 'revealAll' }
  | { type: 'newGame' };

/** 서버가 화면에 보내는 응답. 바뀐 것이 없으면 view 는 오지 않는다. */
export interface Snapshot<V> {
  now: number;
  version: number;
  view?: V;
  /** 교사용 화면에만: 지금 접속해 있는 학생 id */
  online?: string[];
}
