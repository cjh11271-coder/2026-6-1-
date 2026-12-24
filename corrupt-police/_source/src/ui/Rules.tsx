import type { ReactNode } from 'react';
import { POLICE_RANGE, silentFrom } from '../../shared/rules.ts';
import type { Settings } from '../../shared/types.ts';
import { Modal } from './kit.tsx';

const minutes = (sec: number) =>
  sec % 60 === 0 ? `${sec / 60}분` : sec > 60 ? `${Math.floor(sec / 60)}분 ${sec % 60}초` : `${sec}초`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-7 first:mt-0">
      <h3 className="font-sign text-[21px] leading-tight">{title}</h3>
      <div className="mt-2 space-y-2 text-[16.5px] leading-relaxed">{children}</div>
    </section>
  );
}

const List = ({ children }: { children: ReactNode }) => (
  <ul className="list-disc space-y-1.5 pl-5 marker:text-soft">{children}</ul>
);

/** 지금 방의 설정에 맞춰 보여 주는 게임 규칙 */
export function RulesBody({ settings: s }: { settings: Settings }) {
  const reports = [];
  for (let r = 5; r < s.rounds; r += 5) reports.push(r);
  return (
    <div>
      <Section title="세 가지 신분">
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-lg bg-ink p-4 text-white">
            <p className="font-sign text-[22px] text-exit">도둑 {s.thieves}명</p>
            <p className="mt-1.5 text-[15.5px]">
              숨겨진 피스를 훔칩니다. 부패 경찰이 누구인지 압니다. 추첨이 끝나면 정체가 모두에게 공개됩니다.
            </p>
          </div>
          <div className="rounded-lg bg-navy p-4 text-white">
            <p className="font-sign text-[22px] text-exit">부패 경찰 {s.corrupt}명</p>
            <p className="mt-1.5 text-[15.5px]">
              경찰인 척하며 도둑을 돕습니다. 부패 경찰끼리는 서로를 압니다. 한 팀에 한 명까지만 들어가서, 부패 경찰이 없는 팀도
              있을 수 있습니다.
            </p>
          </div>
          <div className="rounded-lg bg-navy p-4 text-white">
            <p className="font-sign text-[22px]">
              일반 경찰 {POLICE_RANGE.min}~{POLICE_RANGE.max}명
            </p>
            <p className="mt-1.5 text-[15.5px]">도둑을 체포하고, 우리 팀에 부패 경찰이 숨어 있는지 찾아냅니다.</p>
          </div>
        </div>
      </Section>

      <Section title="준비">
        <ol className="list-decimal space-y-1.5 pl-5 marker:font-bold">
          <li>신분과 팀을 추첨합니다. 내 신분은 아무에게도 보여 주지 않습니다.</li>
          <li>도둑이 누구인지 모두에게 공개합니다.</li>
          <li>경찰이 먼저 노선도에 말을 놓습니다. 다 놓으면 모든 경찰의 위치가 공개됩니다.</li>
          <li>
            도둑이 말을 놓습니다. 피스가 있는 역에는 놓을 수 없습니다. 도둑의 위치는 체포될 때까지 비밀입니다.
          </li>
        </ol>
        <p>한 역에 여러 명이 있어도 됩니다. 피스 {s.pieces}개의 위치는 도둑만 압니다.</p>
      </Section>

      <Section title={`라운드 (모두 ${s.rounds}번)`}>
        <p>매 라운드 도둑이 먼저 움직이고, 그다음 경찰이 행동합니다.</p>
        <List>
          <li>
            <b>도둑 이동 ({minutes(s.thiefSeconds)}).</b> 최대 2칸 움직입니다. 피스가 있는 역을 지나거나 그 역에 멈추면 피스를 얻습니다.
            모두 움직이면 부패 경찰에게만 도둑의 위치가 무전으로 들어갑니다. 무전은 ‘내 신분’을 누르고 있을 때만 보입니다. 부패 경찰만
            누르면 티가 나니, 경찰은 모두 라운드마다 한 번씩 누르세요.
          </li>
          <li>
            <b>
              경찰 행동 ({s.turnMode === 'sequential' ? '팀마다 ' : ''}
              {minutes(s.copSeconds)}).
            </b>{' '}
            {s.turnMode === 'sequential'
              ? '한 팀씩 차례로 행동하고, 순서는 라운드마다 바뀝니다. '
              : '모든 팀이 동시에 행동합니다. '}
            한 사람이 {s.actionsPerCop}번 행동합니다. 조사와 체포를 원하는 순서로 하고, 같은 행동을 여러 번 해도 됩니다.
          </li>
        </List>
      </Section>

      <Section title="조사">
        <p>지금 역에서 하거나, 옆 역으로 한 칸 옮겨서 합니다.</p>
        <List>
          <li>도둑이 한 번이라도 지나간 역이면 ‘단서 있음’, 아니면 ‘단서 없음’이 나옵니다.</li>
          <li>결과는 조사한 사람만 볼 수 있습니다. 팀에는 말로 알려 주는데, 거짓말을 해도 됩니다.</li>
          <li>
            단서가 나왔으면 다른 팀에도 알릴지 정합니다. 알리면 어느 역에서 단서가 나왔는지 모든 팀에 공지됩니다. 실제로 단서가 나온
            역만 공지할 수 있습니다.
          </li>
        </List>
      </Section>

      <Section title="체포">
        <p>지금 역에서 하거나, 옆 역으로 한 칸 옮겨서 합니다.</p>
        <List>
          <li>그 역에 도둑이 있으면 성공입니다. 성공과 실패 모두 전체에 공개됩니다.</li>
          <li>부패 경찰은 도둑이 있어도 체포하지 못하고, ‘체포 실패’로 나옵니다.</li>
          <li>체포된 도둑은 훔친 피스를 모두 잃고, 게임이 끝날 때까지 따로 떨어져 있습니다.</li>
        </List>
      </Section>

      <Section title="공개와 대화">
        <List>
          {reports.length > 0 && <li>{reports.join('·')}라운드가 끝나면 도둑이 모은 피스 수를 모두에게 공개합니다.</li>}
          <li>
            {silentFrom(s)}라운드가 시작되기 전까지는, 다른 팀의 자리가 아닌 곳에서 다른 팀과 자유롭게 이야기할 수 있습니다.
          </li>
        </List>
      </Section>

      <Section title="게임이 끝나는 때">
        <List>
          <li>도둑들이 피스를 모두 합쳐 {s.target}개 모았을 때</li>
          <li>일반 경찰이 도둑을 모두 체포했을 때</li>
          <li>{s.rounds}라운드가 끝났을 때</li>
        </List>
      </Section>

      <Section title="부패 경찰 투표">
        <p>
          게임이 끝나면 팀마다 투표로 부패 경찰 한 명을 지목합니다. ‘없음’을 고를 수도 있습니다. 표가 같으면 표가 같은 후보만 놓고 한
          번 더 투표하고, 또 같으면 아무도 지목하지 않습니다.
        </p>
      </Section>

      <Section title="피스 나누기">
        <List>
          <li>
            <b>일반 경찰.</b>{' '}
            {s.arrestReward === 'all' ? '체포한 도둑 한 명당 1개씩 받습니다.' : '우리 팀이 체포한 도둑 한 명당 1개씩 받습니다.'} 우리
            팀의 부패 경찰을 맞히면 1개를 더 받습니다. 부패 경찰로 잘못 지목된 사람은 체포 피스를 받지 못합니다.
          </li>
          <li>
            <b>도둑.</b> 훔친 피스의 절반을 부패 경찰에게 상납하고, 나머지를 잡히지 않은 도둑끼리 나눕니다. 부패 경찰이 모두 들키면
            상납하지 않습니다.
          </li>
          <li>
            <b>부패 경찰.</b> 들키지 않은 사람끼리 상납받은 피스를 나눕니다.
          </li>
        </List>
      </Section>
    </div>
  );
}

export function RulesDialog({ settings, onClose }: { settings: Settings; onClose: () => void }) {
  return (
    <Modal title="게임 규칙" onClose={onClose} wide>
      <RulesBody settings={settings} />
    </Modal>
  );
}
