import { ChevronDown, ChevronUp, CircleHelp, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { neighborsOf, station, type StationId } from '../../shared/board.ts';
import { teamName } from '../../shared/rules.ts';
import type { PlayerAction, PlayerView } from '../../shared/types.ts';
import { Board, LineDot, type Route, type Token } from '../board/Board.tsx';
import type { CameraApi } from '../board/camera.ts';
import { clueMarks, copTokens, failedArrests, nameOf } from '../lib/derive.ts';
import { usePress } from '../lib/hooks.ts';
import { Legend } from '../ui/Legend.tsx';
import { ArrestSplash, ClaimTag, FeedFlash, FeedList, SilenceTape, TeamRecords, ThiefSplash } from '../ui/records.tsx';
import { CopPane, MovePane, PlacePane, ReportPane, RoundEndPane, VotePane, WaitPane } from './panes.tsx';
import { SecretCard } from './Secret.tsx';

type Tab = 'act' | 'team' | 'feed';

/** 단계가 바뀌면 저절로 처음 값으로 돌아가는 상태 */
function usePhaseState<T>(key: string, initial: T): [T, (value: T) => void] {
  const [s, set] = useState({ key, value: initial });
  return [s.key === key ? s.value : initial, (value) => set({ key, value })];
}

export function MapScreen({ view, send }: { view: PlayerView; send: (a: PlayerAction) => Promise<boolean> }) {
  const { me, phase, phaseKey } = view;
  const board = useRef<CameraApi>(null);
  const [pressed, bind] = usePress();
  const [tab, setTab] = usePhaseState<Tab>(phaseKey, 'act');
  const [wideMap, setWideMap] = usePhaseState(phaseKey, false);
  const [info, setInfo] = usePhaseState<StationId | null>(phaseKey, null);
  const [legend, setLegend] = useState(false);

  const isThief = me.role === 'thief';
  const placing = (phase === 'placeCops' && !isThief) || (phase === 'placeThieves' && isThief);
  const moving = phase === 'thieves' && isThief && !me.arrested && !me.done;
  const pending = me.pendingId !== null && !view.over;
  const acting =
    phase === 'cops' && !isThief && view.activeTeams.includes(me.team!) && me.actionsLeft > 0 && !pending;

  // 말 배치: 선생님 화면에 전해지기 전에도 고른 역을 바로 보여 준다
  const [picked, setPicked] = usePhaseState<StationId | null>(phaseKey, me.pos);
  // 도둑 이동: 고른 길
  const myDraft = view.thief?.thieves.find((t) => t.id === me.id)?.draft;
  const [path, setPath] = usePhaseState<readonly StationId[]>(phaseKey, myDraft ?? []);
  // 경찰 행동: 고른 역. 행동하고 나면 새 위치에서 다시 고른다
  const [target, setTarget] = usePhaseState<StationId | null>(`${phaseKey}/${me.pos}/${me.actionsLeft}`, me.pos);

  const tip = path[path.length - 1] ?? me.pos;
  const reachable = useMemo<readonly StationId[]>(() => {
    if (acting && me.pos) return [me.pos, ...neighborsOf(me.pos)];
    if (moving && tip && path.length < 2) return neighborsOf(tip);
    return [];
  }, [acting, moving, me.pos, tip, path.length]);

  const drawPath = (next: readonly StationId[]) => {
    setPath(next);
    void send({ type: 'draft', path: [...next] });
  };
  const place = async (id: StationId) => {
    if (me.done) return setInfo(id);
    const before = picked;
    setPicked(id);
    if (!(await send({ type: 'place', station: id }))) setPicked(before);
  };

  const tapStation = (id: StationId) => {
    if (placing) return void place(id);
    if (acting && reachable.includes(id)) return setTarget(id);
    if (moving) {
      if (reachable.includes(id)) return drawPath([...path, id]);
      if (path.length && id === tip) return drawPath(path.slice(0, -1));
    }
    setInfo(id);
  };
  const show = (id: StationId) => {
    board.current?.focus(id);
    setInfo(id);
  };

  // 내가 움직일 차례가 되면 내 말이 보이게 한다
  const myTurn = placing || moving || acting;
  useEffect(() => {
    if (myTurn && me.pos) board.current?.focus(me.pos);
    // 차례가 시작될 때와 말이 옮겨졌을 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phaseKey, myTurn, me.pos]);

  const tokens = useMemo<Token[]>(() => {
    const list = copTokens(view.players, me.id);
    if (phase === 'placeCops' && view.team) {
      for (const t of view.team.placing) {
        const at = t.id === me.id ? picked : t.pos;
        if (at) list.push({ id: t.id, name: nameOf(view, t.id), station: at, team: me.team, me: t.id === me.id, faint: !t.done });
      }
    }
    for (const t of view.thief?.thieves ?? []) {
      const at = t.id === me.id && placing ? picked : t.pos;
      if (at) list.push({ id: t.id, name: nameOf(view, t.id), station: at, team: null, me: t.id === me.id, faint: placing && !t.done });
    }
    if (pressed) {
      // 신분증을 누르고 있는 동안에만 아는 사람의 정체와 무전 위치를 보여 준다
      const corrupt = new Set(me.allies.filter((a) => a.role === 'corrupt').map((a) => a.id));
      for (const t of list) if (corrupt.has(t.id)) t.corrupt = true;
      for (const s of view.radio?.spots ?? []) list.push({ id: `radio-${s.id}`, name: nameOf(view, s.id), station: s.station, team: null });
    }
    return list;
  }, [view, me, phase, picked, placing, pressed]);

  const routes = useMemo<Route[]>(() => {
    if (phase !== 'thieves' || !view.thief) return [];
    const list: Route[] = view.thief.thieves
      .filter((t) => t.id !== me.id && t.pos && t.draft.length)
      .map((t) => ({ id: t.id, stations: [t.pos!, ...t.draft], dashed: true }));
    if (moving && path.length && me.pos) list.push({ id: 'me', stations: [me.pos, ...path] });
    return list;
  }, [phase, view.thief, moving, path, me.id, me.pos]);

  const reports = useMemo(() => view.team?.reports ?? [], [view.team]);
  const clues = useMemo(() => clueMarks(reports, view.feed), [reports, view.feed]);
  const failed = useMemo(() => failedArrests(view), [view]);

  // 할 일이 바뀌면 그 칸을 새로 그려 맨 위부터 보이게 한다
  const step = [phaseKey, me.pendingId, pending && me.investigations.find((x) => x.id === me.pendingId)?.claim, me.actionsLeft, me.done].join('/');

  const pane = (() => {
    if (pending) return <ReportPane key={me.pendingId} view={view} send={send} />;
    if (phase === 'vote') return <VotePane view={view} send={send} />;
    if (placing) return <PlacePane view={view} picked={picked} onPick={(id) => void place(id).then(() => board.current?.focus(id))} send={send} />;
    if (phase === 'thieves' && isThief && !me.arrested) {
      return <MovePane view={view} path={path} onStep={(id) => drawPath([...path, id])} onUndo={() => drawPath(path.slice(0, -1))} send={send} />;
    }
    if (acting) return <CopPane view={view} target={target ?? me.pos!} onPick={setTarget} send={send} />;
    if (phase === 'roundEnd') return <RoundEndPane view={view} />;
    return <WaitPane view={view} />;
  })();

  const tabs: [Tab, string][] = [
    ['act', '할 일'],
    ...(me.team ? ([['team', `팀 기록${reports.length ? ` ${reports.length}` : ''}`]] as [Tab, string][]) : []),
    ['feed', '전체 소식'],
  ];

  return (
    <>
      <div className={`stage ${wideMap ? 'wide-map' : phase === 'vote' ? 'no-map' : ''}`}>
        <div className="relative min-h-0 overflow-hidden">
          <Board
            ref={board}
            tokens={tokens}
            clues={clues}
            pieces={view.thief?.pieces}
            visited={view.thief?.visited}
            reachable={reachable}
            selected={acting ? target : placing ? picked : null}
            routes={routes}
            failed={failed}
            onTap={tapStation}
            home={placing ? picked : me.pos}
          />
          <FeedFlash view={view} />
          <button
            type="button"
            onClick={() => setLegend(!legend)}
            aria-expanded={legend}
            className="absolute bottom-3 left-3 flex min-h-11 items-center gap-1.5 rounded-lg bg-white px-3 text-[15px] font-bold shadow-sign"
          >
            <CircleHelp size={20} aria-hidden /> <span className="sr-only side:not-sr-only">표시 설명</span>
          </button>
          {legend && (
            <div className="pop-in board-card absolute bottom-[68px] left-3 z-[2] max-w-[calc(100%-24px)] p-4 side:max-w-[calc(100%-88px)]">
              <Legend side={view.thief ? 'thief' : 'cop'} />
            </div>
          )}
          {info && !legend && <StationInfo view={view} id={info} onClose={() => setInfo(null)} />}
        </div>

        <aside className="panel" aria-label="할 일과 기록">
          <SilenceTape view={view} className="text-[16px]" />
          <div className="flex shrink-0 border-b-2 border-edge bg-white">
            <div role="tablist" className="flex min-w-0 flex-1">
              {tabs.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => {
                    setTab(key);
                    setWideMap(false);
                  }}
                  className={`min-h-12 flex-1 px-1 text-[16px] font-bold ${
                    tab === key ? 'shadow-[inset_0_-4px_0_var(--color-ink)]' : 'text-soft hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setWideMap(!wideMap)}
              aria-label={wideMap ? '아래 칸 펼치기' : '노선도 크게 보기'}
              className="grid w-12 shrink-0 place-items-center border-l-2 border-edge text-soft side:hidden"
            >
              {wideMap ? <ChevronUp /> : <ChevronDown />}
            </button>
          </div>
          {!wideMap && (
            <div key={tab === 'act' ? step : tab} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
              {tab === 'act' && pane}
              {tab === 'team' && <TeamRecords view={view} reports={reports} onStation={show} />}
              {tab === 'feed' && <FeedList view={view} onStation={show} />}
            </div>
          )}
          <SecretCard view={view} pressed={pressed} bind={bind} />
        </aside>
      </div>
      <ArrestSplash view={view} />
      <ThiefSplash view={view} />
    </>
  );
}

/** 노선도에서 역을 눌렀을 때 뜨는 설명 */
function StationInfo({ view, id, onClose }: { view: PlayerView; id: StationId; onClose: () => void }) {
  const s = station(id);
  const cops = view.players.filter((p) => p.pos === id);
  const reports = (view.team?.reports ?? []).filter((r) => r.station === id);
  const shared = view.feed.filter((f) => f.kind === 'shared' && f.station === id);
  const piece = view.thief?.pieces.find((p) => p.station === id);
  const visited = view.thief?.visited.includes(id);
  return (
    <div className="pop-in board-card absolute bottom-[68px] left-3 z-[2] w-[min(320px,calc(100%-24px))] p-4">
      <button type="button" onClick={onClose} aria-label="닫기" className="absolute top-1 right-1 grid size-11 place-items-center rounded-lg hover:bg-tile">
        <X size={20} />
      </button>
      <p className="flex flex-wrap items-center gap-1.5 pr-9">
        {s.lines.map((l) => (
          <LineDot key={l} line={l} size={20} />
        ))}
        <b className="font-sign text-[22px] font-normal">{id}</b>
      </p>
      <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto text-[15.5px]">
        {piece && <p>{piece.taken ? '피스를 이미 가져갔습니다.' : '피스가 숨겨져 있습니다.'}</p>}
        {visited && <p>도둑이 지나간 역입니다. 조사하면 단서가 나옵니다.</p>}
        {shared.map((f) => (
          <p key={f.id}>
            {f.round}라운드: {'team' in f && teamName(f.team)}이 단서를 공지함
          </p>
        ))}
        {reports.map((r) => (
          <p key={r.id} className="flex flex-wrap items-center gap-1.5">
            {r.round}라운드 {nameOf(view, r.by)} <ClaimTag report={r} />
          </p>
        ))}
        {cops.length > 0 && <p>여기 있는 경찰: {cops.map((c) => c.name).join(', ')}</p>}
        {!piece && !visited && !shared.length && !reports.length && !cops.length && <p className="text-soft">알려진 것이 없습니다.</p>}
      </div>
    </div>
  );
}
