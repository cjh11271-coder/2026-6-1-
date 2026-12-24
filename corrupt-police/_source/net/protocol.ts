/** 선생님 화면과 학생 기기가 주고받는 메시지 */
import type { PlayerAction } from '../shared/types.ts';
import type { StreamMessage } from './stream.ts';

/** 메시지 모양이 바뀌면 올린다. 다르면 화면을 새로 고치라고 안내한다. */
export const VERSION = 1;

/** 메시지의 첫 칸 */
export const KIND = { beacon: 1, knock: 2, toHost: 3, toDevice: 4, shared: 5 } as const;

/** 선생님 화면이 여기 있다는 신호. 방 번호를 아는 기기는 읽을 수 있다. */
export interface Beacon {
  v: number;
  /** 선생님 화면의 공개 키 */
  pub: string;
  /** 교사용 화면을 새로 열 때마다 커지는 번호 */
  boot: number;
  /** 공개 정보가 몇 번째까지 나왔는지 */
  n: number;
  /** away: 교사용 화면이 닫힘 / closed: 방을 지움 */
  end?: 'away' | 'closed';
}

/** 학생 기기의 요청. 번호는 기기마다 1부터 커진다. */
export type Call = { i: number } & ({ join: string; token: string } | { act: PlayerAction });

export interface ToHost {
  /** 보낸 시각 (기기의 시계) */
  t: number;
  /** 입장한 학생의 자리 */
  seat?: string;
  /** TV 처럼 공개 화면만 보는 기기 */
  watch?: boolean;
  /** 몇 번째까지 받았는지: [공개 정보, 내 정보] */
  have: readonly [number, number];
  /** 바로 답해 달라는 표시 */
  ask?: boolean;
  /** 아직 답을 받지 못한 요청 전부. 순서대로 처리된다. */
  calls?: Call[];
}

export interface Result {
  i: number;
  error?: string;
}

export interface ToDevice {
  boot: number;
  /** 선생님 화면의 시각 */
  now: number;
  /** 받은 메시지의 t 를 그대로 돌려준다. 시계를 맞추는 데 쓴다. */
  t?: number;
  /** 공개 정보를 여는 열쇠 */
  key?: string;
  results?: Result[];
  shared?: StreamMessage;
  /** seat: 누구에게 보낸 것인지 (자리의 앞부분) */
  own?: StreamMessage & { seat: string };
  /** 이 자리는 더 이상 쓸 수 없음 (자리의 앞부분) */
  denied?: string;
}

export type Shared = StreamMessage & { boot: number };

export const seatTag = (seat: string): string => seat.slice(0, 8);

/** 시간 간격 (밀리초). 시험할 때는 줄여서 쓴다. */
export const TIMING = {
  /** 선생님 화면이 있다는 신호 */
  beacon: 4000,
  /** 학생 기기가 아직 있다는 신호 */
  heartbeat: 6000,
  /** 답이 없는 요청을 다시 보내기까지 */
  retry: 2000,
  /** 요청을 포기하기까지 */
  giveUp: 16_000,
  /** 이만큼 소식이 없으면 끊긴 것으로 본다 */
  lost: 13_000,
  /** 이만큼 소식이 없으면 학생이 접속 중이 아닌 것으로 표시한다 */
  offline: 14_000,
  /** 바뀐 내용을 모아서 보내는 간격 */
  push: 200,
  /** 같은 브라우저의 창끼리 연결되는지 기다려 보는 시간 */
  local: 700,
  /** 요청이 밀렸는지, 끊겼는지 살피는 간격 */
  check: 500,
};
