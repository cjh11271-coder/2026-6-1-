import { ArrowLeft } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { NAME_MAX } from '../../shared/rules.ts';
import { api, messageOf } from '../lib/api.ts';
import { codeFromUrl, saveSeat, type Seat } from '../lib/seat.ts';

/** 방 번호와 이름을 적는 입장권 */
export function JoinForm({ onJoin }: { onJoin: (seat: Seat) => void }) {
  const [code, setCode] = useState(codeFromUrl);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const seat = await api<Seat>('/join', { body: { code, name } });
      saveSeat(seat);
      onJoin(seat);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-full place-items-center bg-tile p-5">
      <div className="w-full max-w-[420px]">
        <a href="/" className="mb-4 inline-flex min-h-11 items-center gap-1.5 font-bold text-soft hover:text-ink">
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
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                autoFocus={!code}
              />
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
