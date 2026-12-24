import { ArrowLeft, Check } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { LinkStatus } from '../../net/device.ts';
import { NAME_MAX } from '../../shared/rules.ts';
import { messageOf } from '../lib/message.ts';
import { digits, homeLink } from '../lib/route.ts';

/** 방 번호를 적는 동안 그 방을 찾은 결과를 바로 알려 준다 */
function RoomFound({ code, status }: { code: string; status: LinkStatus }) {
  if (code.length !== 4) return null;
  const found = status === 'ok';
  const text = {
    connecting: '방을 찾고 있습니다.',
    ok: `${code}번 방을 찾았습니다.`,
    denied: `${code}번 방을 찾았습니다.`,
    noHost: `${code}번 방을 찾지 못했습니다. 방 번호를 확인하세요.`,
    noRelay: '인터넷에 연결되지 않았습니다. 와이파이를 확인하세요.',
    closed: `${code}번 방은 닫혔습니다. 방 번호를 확인하세요.`,
    outdated: '화면이 예전 것입니다. 새로 고친 뒤 입장하세요.',
  }[status];
  const bad = !found && status !== 'connecting' && status !== 'denied';
  return (
    <p role="status" className={`mt-1.5 flex items-center gap-1.5 text-[15.5px] leading-snug font-bold ${bad ? 'text-alert' : ''}`}>
      {found && <Check size={18} strokeWidth={3.5} className="shrink-0" aria-hidden />}
      <span>{text}</span>
      {status === 'outdated' && (
        <button type="button" className="underline underline-offset-4" onClick={() => location.reload()}>
          새로 고침
        </button>
      )}
    </p>
  );
}

/** 방 번호와 이름을 적는 입장권 */
export function JoinForm({
  code,
  onCode,
  status,
  onJoin,
}: {
  code: string;
  onCode: (code: string) => void;
  status: LinkStatus;
  /** 입장한다. 안 되면 이유를 담은 오류를 던진다. */
  onJoin: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onJoin(name);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-full place-items-center bg-tile p-5">
      <div className="w-full max-w-[420px]">
        <a href={homeLink()} className="mb-4 inline-flex min-h-11 items-center gap-1.5 font-bold text-soft hover:text-ink">
          <ArrowLeft size={20} aria-hidden /> 처음으로
        </a>
        <form onSubmit={submit} className="ticket shadow-sign">
          <div className="px-6 pt-5 pb-4">
            <h1 className="font-sign text-[32px] leading-tight">입장권</h1>
            <p className="mt-1 font-medium">선생님 화면에 있는 방 번호를 적으세요.</p>
          </div>
          <div className="ticket-stripe" aria-hidden />
          <div className="space-y-4 px-6 pt-5 pb-6">
            <div>
              <label htmlFor="join-code" className="mb-1.5 block font-bold">
                방 번호 (숫자 4자리)
              </label>
              <input
                id="join-code"
                className="field font-sign h-[68px] text-center text-[38px] tracking-[0.28em]"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                required
                pattern="\d{4}"
                title="숫자 4자리"
                value={code}
                readOnly={busy}
                onChange={(e) => onCode(digits(e.target.value))}
                autoFocus={!code}
              />
              <RoomFound code={code} status={status} />
            </div>
            <div>
              <label htmlFor="join-name" className="mb-1.5 block font-bold">
                이름
              </label>
              <input
                id="join-name"
                className="field h-14 text-center text-[22px] font-bold"
                autoComplete="off"
                maxLength={NAME_MAX}
                required
                value={name}
                readOnly={busy}
                onChange={(e) => setName(e.target.value)}
                autoFocus={Boolean(code)}
              />
            </div>
            {error && (
              <p role="alert" className="rounded-lg bg-white px-3 py-2.5 font-bold text-alert">
                {error}
              </p>
            )}
            <button type="submit" className="btn btn-dark h-14 w-full text-[20px]" disabled={busy}>
              {busy ? '입장하는 중' : '입장하기'}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
