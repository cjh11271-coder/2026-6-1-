/** 학생 기기와 TV 화면을 선생님 화면에 연결해 화면에 보일 내용을 가져온다. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Device, type LinkStatus } from '../../net/device.ts';
import { connect } from '../../net/relays.ts';
import type { PlayerAction } from '../../shared/types.ts';
import { useToast } from '../ui/toast.tsx';
import { useLasting } from './hooks.ts';
import { messageOf } from './message.ts';

export interface Link<V> {
  view: V | null;
  status: LinkStatus;
  /** 선생님 화면의 시각 - 내 시각 (밀리초) */
  offset: number;
  /** 보낸 것에 답이 늦어지고 있음 */
  slow: boolean;
  /** 이름을 적고 입장해 자리를 받는다. 안 되면 이유를 담은 오류를 던진다. */
  join(name: string): Promise<string>;
  /** 행동을 보낸다. 성공하면 true, 실패하면 이유를 알림으로 띄우고 false */
  send(action: PlayerAction): Promise<boolean>;
  /** 자리를 버린다 */
  forget(): void;
}

const START = { view: null, status: 'connecting' as LinkStatus, offset: 0 };
const SLOW_MS = 900;

/**
 * 방 번호 네 자리가 모이면 바로 연결을 시작한다. 이름을 적는 동안 연결이 끝나 입장이 빨라지고,
 * 입장한 뒤에도 같은 연결을 이어서 쓴다. seat 는 처음 연결할 때만 쓴다.
 */
export function useDevice<V>(code: string, opt: { seat?: string; watch?: boolean } = {}): Link<V> {
  const toast = useToast();
  const [state, setState] = useState<{ view: V | null; status: LinkStatus; offset: number }>(START);
  const [sending, setSending] = useState(0);
  const device = useRef<Device | null>(null);
  const seat = useRef(opt.seat);
  const { watch } = opt;

  useEffect(() => {
    setState(START);
    if (code.length !== 4) return;
    const d = new Device({
      code,
      seat: seat.current,
      watch,
      connect,
      onChange: () => setState({ view: d.view as V | null, status: d.status, offset: d.offset }),
    });
    device.current = d;
    return () => {
      device.current = null;
      d.close();
    };
  }, [code, watch]);

  const join = useCallback(async (name: string) => {
    const token = await device.current!.join(name);
    seat.current = token;
    return token;
  }, []);

  const send = useCallback(
    async (action: PlayerAction) => {
      const d = device.current;
      if (!d) return false;
      setSending((n) => n + 1);
      try {
        await d.act(action);
        return true;
      } catch (e) {
        if (d === device.current) toast(messageOf(e), 'bad');
        return false;
      } finally {
        setSending((n) => n - 1);
      }
    },
    [toast],
  );

  const forget = useCallback(() => {
    seat.current = undefined;
    device.current?.forget();
  }, []);

  return { ...state, slow: useLasting(sending > 0, SLOW_MS), join, send, forget };
}
