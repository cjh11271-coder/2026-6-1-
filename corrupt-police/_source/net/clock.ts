/**
 * 탭이 가려져도 느려지지 않는 타이머.
 *
 * 브라우저는 가려진 탭의 타이머를 1초(오래되면 1분)에 한 번만 울린다. 선생님이 TV 창을 앞에 띄우면
 * 교사용 화면이 바로 그런 탭이 되므로, 느려지지 않는 워커에게 시간을 재게 한다.
 */

type Stop = () => void;

const SOURCE = `
const timers = new Map();
onmessage = ({ data: [id, ms, repeat] }) => {
  if (ms < 0) {
    clearInterval(timers.get(id));
    timers.delete(id);
  } else {
    timers.set(id, (repeat ? setInterval : setTimeout)(() => {
      if (!repeat) timers.delete(id);
      postMessage(id);
    }, ms));
  }
};`;

const waiting = new Map<number, { run: () => void; repeat: boolean }>();
let nextId = 1;
let worker: Worker | null | undefined;

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const url = URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = ({ data: id }: MessageEvent<number>) => {
      const timer = waiting.get(id);
      if (!timer) return;
      if (!timer.repeat) waiting.delete(id);
      timer.run();
    };
  } catch {
    worker = null; // 워커를 만들 수 없는 곳에서는 보통 타이머를 쓴다
  }
  return worker;
}

function start(run: () => void, ms: number, repeat: boolean): Stop {
  const w = getWorker();
  if (!w) {
    const id = repeat ? setInterval(run, ms) : setTimeout(run, ms);
    return () => clearInterval(id);
  }
  const id = nextId++;
  waiting.set(id, { run, repeat });
  w.postMessage([id, ms, repeat]);
  return () => {
    if (waiting.delete(id)) w.postMessage([id, -1, false]);
  };
}

/** 돌려준 함수를 부르면 멈춘다 */
export const after = (ms: number, run: () => void): Stop => start(run, ms, false);
export const every = (ms: number, run: () => void): Stop => start(run, ms, true);
