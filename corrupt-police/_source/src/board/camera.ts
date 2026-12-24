import { useCallback, useEffect, useMemo, useRef, type PointerEvent, type RefObject } from 'react';
import { BOARD_HEIGHT, BOARD_WIDTH, station, STATIONS, type StationId } from '../../shared/board.ts';

/** 화면 좌표 = 판 좌표 × k + (x, y) */
interface Camera {
  x: number;
  y: number;
  k: number;
}

export interface CameraApi {
  /** 판 전체가 보이게 */
  fit(): void;
  /** 그 역이 가운데 오게 */
  focus(id: StationId): void;
  zoom(factor: number): void;
}

/** 이보다 작게 보이면 역 이름을 줄이고 말을 점으로 그린다 */
const FAR_BELOW = 0.6;
/** 이보다도 작으면 큰 역 이름만 남긴다 */
const MID_BELOW = 0.42;
const MAX_ZOOM = 3;
const TAP_SLOP = 9;

interface Options {
  /** 움직이지 않는 화면 (TV) */
  still: boolean;
  /** 고를 수 있는 역. 살짝 빗나가게 눌러도 이쪽을 먼저 고른다 */
  prefer: RefObject<readonly StationId[]>;
  onTap: RefObject<((id: StationId) => void) | undefined>;
  /** 처음 보여 줄 역. 없으면 전체 */
  start: StationId | null;
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useCamera(
  svgRef: RefObject<SVGSVGElement | null>,
  layerRef: RefObject<SVGGElement | null>,
  { still, prefer, onTap, start }: Options,
) {
  const cam = useRef<Camera>({ x: 0, y: 0, k: 1 });
  const size = useRef({ w: 0, h: 0 });
  const frame = useRef(0);
  /** 전체 보기 상태인지. 화면 크기가 바뀌면 다시 맞춘다 */
  const fitted = useRef(true);

  const fitScale = () => Math.min(size.current.w / BOARD_WIDTH, size.current.h / BOARD_HEIGHT);

  const apply = useCallback(
    (next: Camera) => {
      const { w, h } = size.current;
      if (!w || !h) return;
      const k = Math.min(MAX_ZOOM, Math.max(fitScale(), next.k));
      // 판이 화면 밖으로 달아나지 않게 한다. 가장자리 역도 가운데 가까이 올 수 있게 여유를 둔다.
      const hold = (at: number, board: number, view: number, rest: number) => {
        const spare = view - board * k;
        if (spare >= 0) return spare * rest;
        const slack = Math.min(90, -spare);
        return Math.min(slack, Math.max(spare - slack, at));
      };
      // 다 들어올 때는 아래쪽 단추에 가리지 않게 조금 위로 둔다
      cam.current = { k, x: hold(next.x, BOARD_WIDTH, w, 0.5), y: hold(next.y, BOARD_HEIGHT, h, 0.38) };
      const { x, y } = cam.current;
      layerRef.current?.setAttribute('transform', `translate(${x} ${y}) scale(${k})`);
      const svg = svgRef.current;
      if (svg) {
        svg.style.setProperty('--u', String(Math.max(0.8, 1 / k)));
        svg.dataset.zoom = k < FAR_BELOW ? (k < MID_BELOW ? 'far' : 'mid') : 'near';
      }
    },
    [layerRef, svgRef],
  );

  const glide = useCallback(
    (to: Camera) => {
      cancelAnimationFrame(frame.current);
      if (reducedMotion()) {
        apply(to);
        return;
      }
      const from = { ...cam.current };
      const began = performance.now();
      const run = (t: number) => {
        const p = Math.min(1, (t - began) / 320);
        const e = 1 - (1 - p) ** 3;
        apply({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e });
        if (p < 1) frame.current = requestAnimationFrame(run);
      };
      frame.current = requestAnimationFrame(run);
    },
    [apply],
  );

  const centered = (id: StationId, k: number): Camera => {
    const s = station(id);
    return { k, x: size.current.w / 2 - s.x * k, y: size.current.h / 2 - s.y * k };
  };

  /** 화면 크기를 아직 모를 때 받은 요청. 크기를 알게 되면 이 역을 보여 준다 */
  const startRef = useRef(start);

  const camera = useMemo<CameraApi>(
    () => ({
      fit() {
        fitted.current = true;
        if (size.current.w) glide({ x: 0, y: 0, k: 0 });
        else startRef.current = null;
      },
      focus(id) {
        if (!size.current.w) {
          startRef.current = id;
          return;
        }
        fitted.current = false;
        glide(centered(id, Math.max(cam.current.k, 1.05)));
      },
      zoom(factor) {
        fitted.current = false;
        const { x, y, k } = cam.current;
        const next = Math.min(MAX_ZOOM, Math.max(fitScale(), k * factor));
        const [cx, cy] = [size.current.w / 2, size.current.h / 2];
        glide({ k: next, x: cx - ((cx - x) / k) * next, y: cy - ((cy - y) / k) * next });
      },
    }),
    [glide],
  );

  // 화면 크기를 따라간다
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const watch = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect;
      if (!w || !h) return; // 접혀 있는 동안에는 그대로 둔다
      const before = size.current;
      const first = before.w === 0;
      size.current = { w, h };
      if (first && startRef.current && !still) {
        fitted.current = false;
        apply(centered(startRef.current, 1.05));
      } else if (first || fitted.current) {
        apply({ x: 0, y: 0, k: 0 });
      } else {
        const { x, y, k } = cam.current;
        apply({ k, x: x + (w - before.w) / 2, y: y + (h - before.h) / 2 });
      }
    });
    watch.observe(svg);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame.current);
      size.current = { w: 0, h: 0 };
    };
  }, [apply, still, svgRef]);

  // 휠로 확대·축소 (화면이 같이 스크롤되지 않게 직접 등록)
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || still) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelAnimationFrame(frame.current);
      fitted.current = false;
      const box = svg.getBoundingClientRect();
      const [px, py] = [e.clientX - box.left, e.clientY - box.top];
      const { x, y, k } = cam.current;
      const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const next = Math.min(MAX_ZOOM, Math.max(fitScale(), k * Math.exp(-step * (e.ctrlKey ? 0.01 : 0.0016))));
      apply({ k: next, x: px - ((px - x) / k) * next, y: py - ((py - y) / k) * next });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [apply, still, svgRef]);

  // 끌기, 두 손가락 확대, 누르기
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const travel = useRef(0);
  const pressedOn = useRef<string | null>(null);

  const stationAt = (clientX: number, clientY: number): StationId | null => {
    const box = svgRef.current!.getBoundingClientRect();
    const { x, y, k } = cam.current;
    const [bx, by] = [(clientX - box.left - x) / k, (clientY - box.top - y) / k];
    let best: StationId | null = null;
    let bestScore = 30 / k;
    for (const s of STATIONS) {
      const bonus = prefer.current?.includes(s.id) ? 14 / k : 0;
      const score = Math.hypot(s.x - bx, s.y - by) - bonus;
      if (score < bestScore) {
        bestScore = score;
        best = s.id;
      }
    }
    return best;
  };

  const local = (e: PointerEvent) => {
    const box = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  const handlers = {
    onPointerDown(e: PointerEvent<SVGSVGElement>) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      cancelAnimationFrame(frame.current);
      if (fingers.current.size === 0) {
        travel.current = 0;
        pressedOn.current = (e.target as Element).closest('[data-station]')?.getAttribute('data-station') ?? null;
      }
      fingers.current.set(e.pointerId, local(e));
      if (!still) e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent<SVGSVGElement>) {
      const before = fingers.current.get(e.pointerId);
      if (!before) return;
      const now = local(e);
      travel.current += Math.hypot(now.x - before.x, now.y - before.y);
      if (still) {
        fingers.current.set(e.pointerId, now);
        return;
      }
      const { x, y, k } = cam.current;
      const other = [...fingers.current.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        travel.current = Infinity;
        const was = Math.hypot(before.x - other.x, before.y - other.y);
        const is = Math.hypot(now.x - other.x, now.y - other.y);
        const next = Math.min(MAX_ZOOM, Math.max(fitScale(), k * (was > 0 ? is / was : 1)));
        const [mx0, my0] = [(before.x + other.x) / 2, (before.y + other.y) / 2];
        const [mx, my] = [(now.x + other.x) / 2, (now.y + other.y) / 2];
        fitted.current = false;
        apply({ k: next, x: mx - ((mx0 - x) / k) * next, y: my - ((my0 - y) / k) * next });
      } else if (travel.current > TAP_SLOP) {
        fitted.current = false;
        e.currentTarget.classList.add('dragging');
        apply({ k, x: x + now.x - before.x, y: y + now.y - before.y });
      }
      fingers.current.set(e.pointerId, now);
    },
    onPointerUp(e: PointerEvent<SVGSVGElement>) {
      if (!fingers.current.delete(e.pointerId)) return;
      e.currentTarget.classList.remove('dragging');
      if (fingers.current.size === 0 && travel.current <= TAP_SLOP) {
        const id = pressedOn.current ?? stationAt(e.clientX, e.clientY);
        if (id) onTap.current?.(id);
      }
    },
    onPointerCancel(e: PointerEvent<SVGSVGElement>) {
      fingers.current.delete(e.pointerId);
      e.currentTarget.classList.remove('dragging');
    },
  };

  return { camera, handlers };
}
