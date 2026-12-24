/**
 * 누가 보느냐에 따라 보낼 정보를 고른다.
 * 비밀(신분, 도둑 위치, 피스 위치, 조사 결과)은 여기서 걸러 선생님 브라우저 밖으로 나가지 않게 한다.
 */
import { silentFrom } from '../shared/rules.ts';
import type { PlayerView, PublicPlayer, PublicView, TeacherView, TeamReport, ThiefInfo } from '../shared/types.ts';
import {
  activeTeams,
  ballotOf,
  copsOf,
  freeThieves,
  heldPieces,
  isCop,
  membersOf,
  pendingOf,
  phaseKey,
  rolesRevealed,
  thievesOf,
  totalPieces,
  turnOrder,
  verdictsOf,
  visitedStations,
  type Investigation,
  type Player,
  type Room,
} from './game.ts';

export function publicView(r: Room): PublicView {
  const revealed = rolesRevealed(r);
  const copsPlaced = revealed && r.phase !== 'placeCops';
  const showAll = r.phase === 'result' && r.step > r.teams.length;

  const players: PublicPlayer[] = r.players.map((p) => ({
    id: p.id,
    name: p.name,
    bot: p.bot,
    team: revealed ? p.team : null,
    isThief: revealed && p.role === 'thief',
    arrested: Boolean(p.arrested),
    pos: copsPlaced && isCop(p) ? p.pos : null,
    done: r.phase === 'draw' ? p.sawCard : p.done,
    actionsLeft: p.actionsLeft,
  }));

  return {
    code: r.code,
    phase: r.phase,
    phaseKey: phaseKey(r),
    round: r.round,
    settings: r.settings,
    endsAt: r.endsAt,
    pausedLeft: r.pausedLeft,
    paused: r.paused,
    turnOrder: turnOrder(r),
    activeTeams: activeTeams(r),
    players,
    feed: r.feed,
    lastReport: r.lastReport,
    silent: !r.over && r.round >= silentFrom(r.settings),
    over: r.over,
    votes:
      r.phase === 'vote'
        ? r.teams.map((team) => {
            const vote = r.votes[team]!;
            const members = membersOf(r, team);
            return {
              team,
              voted: vote.counted ? members.length : members.filter((p) => p.done).length,
              total: members.length,
              counted: vote.counted,
              runoff: vote.runoff !== null,
            };
          })
        : [],
    result:
      r.phase === 'result'
        ? {
            step: r.step,
            steps: r.teams.length + 1,
            verdicts: verdictsOf(r).slice(0, r.step),
            final: showAll ? r.final : null,
          }
        : null,
  };
}

function thiefInfo(r: Room): ThiefInfo[] {
  return thievesOf(r).map((p) => ({
    id: p.id,
    pos: p.arrested ? null : p.pos,
    pieces: heldPieces(r, p.id),
    done: p.done,
    draft: p.draft,
  }));
}

/** 팀에게 보이는 조사 기록. 실제 결과(found)는 절대 넣지 않는다. */
const teamReport = (x: Investigation): TeamReport => ({
  id: x.id,
  round: x.round,
  by: x.by,
  station: x.station,
  claim: x.claim,
  shared: x.shared,
  waiting: x.claim === null && !x.closed,
});

const pieceMarks = (r: Room) => r.pieces.map((x) => ({ station: x.station, taken: x.takenBy !== null }));

type Personal = Pick<PlayerView, 'me' | 'team' | 'thief' | 'radio'>;

/** 그 학생만 볼 수 있는 부분 */
export function personalView(r: Room, p: Player): Personal {
  const team = p.team;
  const allies =
    p.role === 'thief'
      ? r.players.filter((x) => x.id !== p.id && (x.role === 'thief' || x.role === 'corrupt'))
      : p.role === 'corrupt'
        ? r.players.filter((x) => x.id !== p.id && x.role === 'corrupt')
        : [];

  return {
    me: {
      id: p.id,
      name: p.name,
      role: p.role,
      team,
      sawCard: p.sawCard,
      pos: p.arrested ? null : p.pos,
      done: p.done,
      actionsLeft: p.actionsLeft,
      arrested: Boolean(p.arrested),
      vote: p.vote,
      ballot: ballotOf(r, p),
      allies: allies.map((x) => ({ id: x.id, role: x.role! })),
      investigations: r.investigations
        .filter((x) => x.by === p.id)
        .map((x) => ({ ...teamReport(x), found: x.found, closed: x.closed })),
      pendingId: pendingOf(r, p.id)?.id ?? null,
    },
    team:
      team && rolesRevealed(r)
        ? {
            placing:
              r.phase === 'placeCops'
                ? membersOf(r, team).map((x) => ({ id: x.id, pos: x.pos, done: x.done }))
                : [],
            reports: r.investigations.filter((x) => x.team === team).map(teamReport),
          }
        : null,
    thief:
      p.role === 'thief' && !p.arrested && rolesRevealed(r)
        ? {
            thieves: thiefInfo(r),
            pieces: pieceMarks(r),
            total: totalPieces(r),
            visited: [...visitedStations(r)],
          }
        : null,
    radio: p.role === 'corrupt' ? r.radio : null,
  };
}

export const playerView = (r: Room, p: Player): PlayerView => ({ ...publicView(r), ...personalView(r, p) });

/** 선생님에게만 보이는 부분 */
export function teacherExtras(r: Room): Pick<TeacherView, 'rejoinOpen' | 'secret'> {
  return {
    rejoinOpen: Object.fromEntries(r.players.filter((p) => p.rejoinOpen).map((p) => [p.id, true])),
    secret: {
      roles: Object.fromEntries(r.players.filter((p) => p.role).map((p) => [p.id, p.role!])),
      teams: Object.fromEntries(r.players.filter((p) => p.team).map((p) => [p.id, p.team!])),
      sawCard: r.players.filter((p) => p.sawCard).map((p) => p.id),
      positions: Object.fromEntries(
        [...copsOf(r), ...freeThieves(r)].filter((p) => p.pos).map((p) => [p.id, p.pos!]),
      ),
      thieves: thiefInfo(r),
      pieces: pieceMarks(r),
      total: totalPieces(r),
      visited: [...visitedStations(r)],
      investigations: r.investigations.map(({ id, round, by, station, found, claim, shared }) => ({
        id,
        round,
        by,
        station,
        found,
        claim,
        shared,
      })),
      votes: Object.fromEntries(r.players.filter((p) => p.vote).map((p) => [p.id, p.vote!])),
    },
  };
}

export const teacherView = (r: Room): TeacherView => ({ ...publicView(r), ...teacherExtras(r) });
