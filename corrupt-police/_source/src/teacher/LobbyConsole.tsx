import { Bot, ChevronDown, Copy, MonitorUp, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  CLASS_SETTINGS,
  composition,
  maxMinutes,
  ORIGINAL_SETTINGS,
  POLICE_RANGE,
  SETTING_LIMITS,
} from '../../shared/rules.ts';
import type { Settings, TeacherAction, TeacherView } from '../../shared/types.ts';
import { joinUrl, tvLink } from '../lib/route.ts';
import { Qr } from '../ui/Qr.tsx';
import { SiteAddress } from '../ui/SiteAddress.tsx';
import { useToast } from '../ui/toast.tsx';
import { NextStepButton } from './NextStep.tsx';
import { OnlineDot } from './Students.tsx';

type Send = (a: TeacherAction) => Promise<boolean>;

export function LobbyConsole({
  view,
  online,
  send,
  onPick,
}: {
  view: TeacherView;
  online: readonly string[];
  send: Send;
  onPick: (id: string) => void;
}) {
  const toast = useToast();
  const bots = view.players.filter((p) => p.bot).length;
  const goal = view.settings.thieves + view.settings.corrupt + POLICE_RANGE.min;
  const url = joinUrl(view.code);
  const copy = () =>
    navigator.clipboard.writeText(url).then(
      () => toast('주소를 복사했습니다. 학급 게시판이나 단체 대화방에 붙여 넣으세요.'),
      () => toast('복사하지 못했습니다. QR 코드를 쓰거나 주소를 직접 적어 주세요.', 'bad'),
    );

  return (
    <div className="min-h-0 overflow-y-auto">
      <div className="mx-auto grid max-w-[1320px] items-start gap-5 p-4 sm:p-6 lg:grid-cols-2">
        <div className="space-y-5">
          <section className="overflow-hidden rounded-xl bg-exit shadow-sign">
            <div className="grid items-center gap-6 p-6 sm:grid-cols-[176px_minmax(0,1fr)]">
              <Qr text={url} className="size-[176px] rounded-lg" />
              <div className="min-w-0">
                <p className="font-bold">방 번호</p>
                <p className="font-sign text-[76px] leading-none tracking-wide tabular-nums">{view.code}</p>
                <p className="mt-3 text-[16px] leading-snug font-medium">
                  QR 코드를 찍거나, 아래 주소에서 ‘학생용’을 누르고 방 번호를 적습니다.
                </p>
                <p className="mt-1 text-[17px] leading-snug font-extrabold">
                  <SiteAddress />
                </p>
                <button type="button" className="mt-1 inline-flex min-h-11 items-center gap-1.5 font-bold underline underline-offset-4" onClick={() => void copy()}>
                  <Copy size={18} aria-hidden /> 입장 주소 복사하기
                </button>
              </div>
            </div>
            <a href={tvLink(view.code)} target="_blank" rel="noreferrer" className="btn btn-dark h-14 w-full rounded-none text-[18px]">
              <MonitorUp size={22} aria-hidden /> TV 화면 열기 (새 창)
            </a>
          </section>

          <p className="flex items-start gap-2.5 rounded-xl bg-white px-5 py-4 text-[16px] leading-snug shadow-sign">
            <TriangleAlert size={22} className="mt-px shrink-0 text-alert" aria-hidden />
            <span>
              <b>게임이 끝날 때까지 이 창을 닫지 마세요.</b> 이 창이 게임을 진행합니다.{' '}
              <span className="pointer-coarse:hidden">TV 화면이나 다른 창으로 가려 두는 것은 괜찮습니다.</span>
              <span className="hidden pointer-coarse:inline">
                휴대폰이나 태블릿은 다른 앱으로 넘어가면 게임도 멈추므로, 되도록 PC에서 진행하세요.
              </span>
            </span>
          </p>

          <section className="board-card p-5">
            <h2 className="font-sign text-[24px]">들어온 학생 {view.players.length}명</h2>
            {view.players.length === 0 ? (
              <p className="mt-3 rounded-lg bg-tile px-4 py-6 text-center text-soft">아직 아무도 들어오지 않았습니다.</p>
            ) : (
              <ul className="mt-3 flex flex-wrap gap-2">
                {view.players.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => onPick(p.id)}
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-tile px-3 text-[16.5px] font-bold hover:bg-exit/50"
                    >
                      <OnlineDot on={online.includes(p.id)} /> {p.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-edge pt-4">
              <span className="mr-auto text-[15px] text-soft">
                혼자 미리 해 보려면 봇을 넣으세요. 봇은 저절로 움직입니다.
              </span>
              {bots > 0 && (
                <button type="button" className="btn btn-line btn-small" onClick={() => void send({ type: 'removeBots' })}>
                  봇 {bots}명 빼기
                </button>
              )}
              <button
                type="button"
                className="btn btn-line btn-small"
                onClick={() => void send({ type: 'addBots', count: Math.max(1, goal - view.players.length) })}
              >
                <Bot size={19} aria-hidden /> 봇 {Math.max(1, goal - view.players.length)}명 넣기
              </button>
            </div>
          </section>
        </div>

        <div className="space-y-5">
          <CompositionCard view={view} />
          <SettingsCard settings={view.settings} send={send} />
          <section className="board-card p-5">
            <NextStepButton view={view} send={send}>
              <p className="mt-2 text-[15.5px] text-soft">추첨이 시작되면 새로운 학생은 들어올 수 없습니다.</p>
            </NextStepButton>
          </section>
        </div>
      </div>
    </div>
  );
}

function CompositionCard({ view }: { view: TeacherView }) {
  const c = composition(view.players.length, view.settings);
  const cells = [
    ['도둑', c.thieves, 'bg-ink text-exit'],
    ['부패 경찰', c.corrupt, 'bg-navy text-exit'],
    ['일반 경찰', c.police, 'bg-navy text-white'],
  ] as const;
  return (
    <section className="board-card p-5">
      <h2 className="font-sign text-[24px]">인원 구성</h2>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        {cells.map(([name, n, look]) => (
          <div key={name} className={`rounded-lg px-2 py-3 text-center ${look}`}>
            <dt className="text-[15.5px] font-bold">{name}</dt>
            <dd className="font-sign text-[40px] leading-none tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>
      {c.error ? (
        <p className="mt-3 font-bold text-alert">{c.error}</p>
      ) : (
        <p className="mt-3 text-[16px]">
          경찰 {c.cops}명을 {view.settings.teams}팀으로 나눕니다: <b>{c.teamSizes.map((n) => `${n}명`).join(', ')}</b>
        </p>
      )}
      {c.notice && <p className="mt-1 text-[15.5px] text-soft">{c.notice}</p>}
    </section>
  );
}

const same = (a: Settings, b: Settings) => (Object.keys(a) as (keyof Settings)[]).every((k) => a[k] === b[k]);

const FIELDS: [keyof typeof SETTING_LIMITS, string, string][] = [
  ['placeSeconds', '말 배치 시간', '초'],
  ['thiefSeconds', '도둑 이동 시간', '초'],
  ['copSeconds', '경찰 행동 시간', '초'],
  ['rounds', '라운드 수', '번'],
  ['pieces', '숨길 피스', '개'],
  ['target', '도둑이 모아야 할 피스', '개'],
  ['thieves', '도둑', '명'],
  ['corrupt', '부패 경찰', '명'],
  ['teams', '경찰 팀', '팀'],
  ['actionsPerCop', '경찰 1명의 행동', '번'],
  ['autoNext', '다음 라운드 자동 시작 (0이면 직접)', '초'],
];

function SettingsCard({ settings: s, send }: { settings: Settings; send: Send }) {
  const [open, setOpen] = useState(false);
  const set = (settings: Partial<Settings>) => void send({ type: 'settings', settings });
  const presets = [
    ['원작 규칙', ORIGINAL_SETTINGS, '도둑 이동 3분, 경찰은 팀마다 차례로 5분'],
    ['수업용 (시간 단축)', CLASS_SETTINGS, '도둑 이동 1분, 경찰은 모든 팀이 동시에 2분'],
  ] as const;
  const max = maxMinutes(s);

  return (
    <section className="board-card p-5">
      <h2 className="font-sign text-[24px]">진행 방식</h2>
      <div className="mt-3 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="진행 방식">
        {presets.map(([name, preset, text]) => {
          const on = same(s, preset);
          return (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => set(preset)}
              className={`rounded-lg border-2 p-3.5 text-left ${on ? 'border-ink bg-exit' : 'border-edge hover:border-ink/50'}`}
            >
              <span className="block text-[18px] font-extrabold">{name}</span>
              <span className="mt-0.5 block text-[15px] leading-snug">{text}</span>
              <span className="mt-1.5 block text-[15px] font-bold">길어도 {maxMinutes(preset)}분</span>
            </button>
          );
        })}
      </div>
      {max > 80 && (
        <p className="mt-3 rounded-lg bg-tile px-3.5 py-2.5 text-[15.5px] leading-snug">
          지금 설정으로 시간을 끝까지 쓰면 <b>{max}분</b>이 걸립니다. 먼저 끝낸 팀은 바로 넘어가므로 실제로는 더 짧지만, 한두 시간 수업
          안에 마치려면 ‘수업용’을 권합니다.
        </p>
      )}

      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="mt-3 inline-flex min-h-11 items-center gap-1.5 font-bold text-soft hover:text-ink"
      >
        <ChevronDown size={20} className={open ? 'rotate-180' : ''} aria-hidden /> 하나씩 바꾸기
      </button>
      {open && (
        <div className="mt-2 grid gap-x-5 gap-y-3 sm:grid-cols-2">
          {FIELDS.map(([key, label, unit]) => (
            <NumberField key={key} id={`set-${key}`} label={label} unit={unit} value={s[key]} limit={SETTING_LIMITS[key]} onChange={(v) => set({ [key]: v })} />
          ))}
          <Choice
            label="경찰 팀의 순서"
            value={s.turnMode}
            options={[
              ['sequential', '한 팀씩 차례로'],
              ['simultaneous', '모든 팀 동시에'],
            ]}
            onChange={(turnMode) => set({ turnMode })}
          />
          <Choice
            label="도둑 체포 피스를 받는 사람"
            value={s.arrestReward}
            options={[
              ['all', '모든 일반 경찰'],
              ['team', '체포한 팀만'],
            ]}
            onChange={(arrestReward) => set({ arrestReward })}
          />
        </div>
      )}
    </section>
  );
}

function NumberField({
  id,
  label,
  unit,
  value,
  limit,
  onChange,
}: {
  id: string;
  label: string;
  unit: string;
  value: number;
  limit: { min: number; max: number };
  onChange: (v: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Math.round(Number(text));
    if (!text.trim() || !Number.isFinite(n)) setText(String(value));
    else if (n !== value) onChange(n);
  };
  return (
    <div>
      <label htmlFor={id} className="block text-[15px] font-bold">
        {label}
      </label>
      <div className="mt-1 flex items-center gap-2">
        <input
          id={id}
          type="number"
          className="field min-h-11 w-24 text-right tabular-nums"
          min={limit.min}
          max={limit.max}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
        <span className="text-[15px] text-soft">
          {unit} ({limit.min}~{limit.max})
        </span>
      </div>
    </div>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="text-[15px] font-bold">{label}</legend>
      <div className="mt-1 flex overflow-hidden rounded-lg border-2 border-edge">
        {options.map(([v, name]) => (
          <button
            key={v}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className={`min-h-10 flex-1 px-2 text-[15px] font-bold ${value === v ? 'bg-ink text-white' : 'hover:bg-tile'}`}
          >
            {name}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
