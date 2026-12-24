/** 여러 화면에서 함께 쓰는 조각들 */
(function () {
  'use strict';
  const { MONSTERS, WEAPONS, ITEMS, cardName } = Engine;
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (n, cls) => `<img class="ic ${cls || ''}" src="img/${n}.webp" alt="">`;

  /** 바뀐 곳만 고쳐 그린다. 쓰던 입력칸(한글 조합 중 포함)과 스크롤, 진행 중인 움직임이 그대로 남는다. */
  function mount(el, html) {
    if (!el || el._html === html) return;
    el._html = html;
    const t = document.createElement('template'); t.innerHTML = html;
    patch(el, t.content);
  }
  // 이름표(id, data-k, data-submit)가 같으면 같은 것으로 본다. data-k가 달라지면 새로 만들어서 움직임이 다시 나온다.
  const keyOf = n => n.nodeType === 1 ? n.id || n.dataset.k || n.dataset.submit || '' : '';
  const alike = (a, b) => a.nodeName === b.nodeName && keyOf(a) === keyOf(b);
  const drop = n => { const next = n.nextSibling; n.remove(); return next; };
  function patch(from, to) {
    let a = from.firstChild;
    Array.from(to.childNodes).forEach(b => {
      if (keyOf(b)) { // 짝이 뒤쪽에 있으면 옮기지 않고(옮기면 입력이 끊긴다) 앞의 것들을 지운다
        let m = a; while (m && !alike(m, b)) m = m.nextSibling;
        while (m && a !== m) a = drop(a);
      }
      if (a && alike(a, b)) { sync(a, b); a = a.nextSibling; } else from.insertBefore(b, a);
    });
    while (a) a = drop(a);
  }
  function sync(a, b) {
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.hasAttribute('data-timer')) return; // 시계는 tick()이 맡는다
    Array.from(b.attributes).forEach(x => { if (a.getAttribute(x.name) !== x.value) a.setAttribute(x.name, x.value); });
    Array.from(a.attributes).forEach(x => { if (!b.hasAttribute(x.name)) a.removeAttribute(x.name); });
    if (a.nodeName === 'INPUT' && !a.id) a.checked = b.checked; // id가 있으면 사용자가 고른 대로 둔다
    patch(a, b);
  }
  let toastT;
  function toast(msg, bad) {
    const t = $('#toast'); t.textContent = msg; t.className = 'on' + (bad ? ' bad' : '');
    clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, bad ? 4500 : 2600);
  }
  /** 창 띄우기. 버튼 value를 돌려준다. (취소는 '') */
  function dialog(html, buttons) {
    const d = $('#dlg');
    if (d.open) d.close('');
    d.innerHTML = `<form method="dialog">${html}<div class="row end">${(buttons || [['', '취소', 'ghost'], ['ok', '확인']]).map(b => `<button value="${b[0]}" class="btn ${b[2] || ''}">${b[1]}</button>`).join('')}</div></form>`;
    d.returnValue = '';
    return new Promise(res => { d.onclose = () => res(d.returnValue); d.showModal(); });
  }
  const confirm = (title, body, ok) => dialog(`<h3>${title}</h3><p>${body || ''}</p>`, [['', '취소', 'ghost'], ['ok', ok || '확인']]);

  const HATS = ['#ff9a2e', '#7ddb57', '#5cc4ff', '#ff8fc4', '#ffd23f', '#a274ff', '#ff5a4f', '#35d6b4', '#c79a6b', '#9fb2c8'];
  function ghost(av, cls) {
    const c = HATS[av % 10], L = 'ABCDEFGHIJ'[av % 10];
    return `<svg class="ghost ${cls || ''}" viewBox="0 0 100 120" aria-hidden="true"><g stroke="#160b2e" stroke-width="5" stroke-linejoin="round"><path d="M20 62c0-22 60-22 60 0l12 16-10 6v24c-5 8-10 0-15 0s-9 8-17 8-12-8-17-8-10 8-15 0V84L8 78z" fill="#f1eaff"/><path d="M34 40 52 5c4-5 12 3 9 7l-3 6 9 22z" fill="${c}"/><ellipse cx="50" cy="43" rx="41" ry="9" fill="${c}"/></g><circle cx="38" cy="62" r="4" fill="#160b2e"/><circle cx="62" cy="62" r="4" fill="#160b2e"/><path d="M45 66q5 5 10 0" fill="none" stroke="#160b2e" stroke-width="3" stroke-linecap="round"/><circle cx="50" cy="89" r="15" fill="${c}" stroke="#160b2e" stroke-width="4"/><text x="50" y="96" text-anchor="middle" font-size="20" font-weight="900" fill="#160b2e" font-family="sans-serif">${L}</text></svg>`;
  }
  const P = (pub, id) => pub.players.find(p => p.id === id) || { name: '?', av: 0, score: 0 };
  const tag = (pub, id, cls) => { const p = P(pub, id); return `<span class="tag ${cls || ''}">${ghost(p.av)}<b>${esc(p.name)}</b></span>`; };
  const loot = mid => MONSTERS[mid].loot.map(c => `<span class="loot">${icon(c)}${cardName(c)}</span>`).join('');

  const PHASES = {
    lobby: ['입장', '팀이 모이는 중이에요'],
    alliance: ['동맹 맺기', '최대 3팀까지, 한 번 맺으면 끝까지!'],
    transfer: ['1단계 승점 나누기', '동맹끼리 승점을 넘겨줄 수 있어요'],
    order: ['2단계 공격 순서', '승점이 높은 팀부터 공격해요'],
    pick: ['3단계 몰래 고르기', '전장과 무기를 몰래 골라요'],
    attack: ['4단계 공격!', '순서대로 공격이 펼쳐져요'],
    end: ['게임 끝', '최종 결과'],
  };

  function fieldCard(f, mid, extra, cls, attrs) {
    if (!mid) return `<div class="field empty ${cls || ''}"><span class="fno">전장 ${f + 1}</span><p>빈칸</p></div>`;
    const M = MONSTERS[mid], T = attrs ? 'button' : 'div';
    return `<${T} class="field ${cls || ''}" ${attrs || ''}><span class="fno">전장 ${f + 1}</span><img class="mon" src="img/m${mid}.webp" alt=""><span class="mname">${M.name}</span><span class="hp">${icon('heart')}${M.hp}</span><span class="loots">${loot(mid)}</span>${extra || ''}</${T}>`;
  }
  const fields = (pub, extra) => `<div class="fields">${pub.fields.map((m, f) => fieldCard(f, m, extra ? extra(f) : '')).join('')}</div>`;
  const queue = pub => `<div class="queue"><span class="qlabel">대기열<small>${pub.queue.length}마리</small></span><div class="qlist">${pub.queue.map(m => `<div class="qm" title="${MONSTERS[m].name}"><img src="img/m${m}.webp" alt="${MONSTERS[m].name}"><span>${icon('heart')}${MONSTERS[m].hp}</span></div>`).join('') || '<p class="mut">대기열이 비었어요</p>'}</div></div>`;

  function order(pub, mine) {
    const atk = pub.phase === 'attack';
    return `<ol class="order">${pub.order.map((id, i) => {
      const st = atk ? (i < pub.turn ? 'done' : i === pub.turn ? 'now' : '') : '';
      return `<li class="${st} ${id === mine ? 'mine' : ''}"><i>${i + 1}</i>${tag(pub, id)}<span class="sc">${P(pub, id).score}점</span>${pub.phase === 'pick' ? `<em class="${P(pub, id).done ? 'ok' : ''}">${P(pub, id).done ? '제출' : '고르는 중'}</em>` : ''}</li>`;
    }).join('')}</ol>`;
  }
  function scores(pub, mine) {
    const list = pub.players.slice().sort((a, b) => b.score - a.score);
    return `<ul class="scores">${list.map(p => {
      const g = pub.alliances.findIndex(a => a.includes(p.id));
      return `<li class="${p.id === mine ? 'mine' : ''}">${tag(pub, p.id)}${g >= 0 ? `<span class="ally g${g}">동맹 ${g + 1}</span>` : pub.phase === 'lobby' || pub.phase === 'alliance' ? '' : '<span class="ally">솔로</span>'}<span class="sc">${p.score}점</span></li>`;
    }).join('')}</ul>`;
  }
  const logs = (pub, n) => `<ul class="log">${pub.log.slice(-(n || 40)).reverse().map(l => `<li class="t-${l.type}">${l.r ? `<i>${l.r}R</i>` : ''}${esc(l.text)}</li>`).join('') || '<li class="mut">아직 기록이 없어요</li>'}</ul>`;
  const kills = pub => pub.kills.length ? `<div class="kills">${pub.kills.map(k => `<div><img src="img/m${k.mid}.webp" alt=""><b>${MONSTERS[k.mid].name}</b><small>${esc(P(pub, k.by).name)}</small></div>`).join('')}</div>` : '<p class="mut">아직 쓰러진 몬스터가 없어요</p>';

  /** 이번 공격에서 공개되는 것: 누구 차례였는지, 쓰러뜨렸는지 */
  function lastText(pub) {
    const L = pub.last;
    if (!L) return '';
    const head = `<div class="turnline">${L.turn + 1}번째 ${tag(pub, L.pid)} 공격!</div>`;
    if (!L.kills.length) return head + '<p class="hushed">아무 몬스터도 쓰러지지 않았어요…</p>';
    return head + `<div class="killrow${L.kills.length > 1 ? ' many' : ''}">` + L.kills.map((k, i) => `<div class="killcard" data-k="e${L.n}-${i}"><div class="boom"><img src="img/m${k.mid}.webp" alt=""></div><div><div class="fell"><b>${MONSTERS[k.mid].name}</b> 쓰러짐!</div><div class="got">${tag(pub, k.by)} <span>획득</span><div class="gain">+${MONSTERS[k.mid].hp}점 ${loot(k.mid)}</div></div>${k.enter ? `<small>전장 ${k.f + 1}에 ${MONSTERS[k.enter].name} 등장!</small>` : ''}</div></div>`).join('') + '</div>';
  }
  function result(pub) {
    const R = pub.result;
    return `<div class="result"><div class="winner">${icon('trophy')}<div><small>${R.early ? '여기까지의 점수로 ' : ''}승리!</small><div>${R.winners.map(id => tag(pub, id)).join(' ')}</div><p>${icon('piece')} 상품 피스 6개${R.winners.length > 1 ? ` → 한 팀에 ${R.prize}개씩` : ''}</p></div></div>
      <ol class="ranks">${R.rows.map(r => `<li class="${r.rank === 1 ? 'first' : ''}"><i>${r.rank}</i><div>${r.members.map((m, i) => tag(pub, m) + (r.members.length > 1 ? `<span class="sc">${r.scores[i]}점</span>` : '')).join(' + ')}${r.members.length > 1 ? `<small>${r.sum} ÷ ${r.members.length}</small>` : ''}</div><b>${r.members.length > 1 ? r.final.toFixed(1) : r.final}점</b></li>`).join('')}</ol></div>`;
  }
  const replay = list => `<ul class="log secret" data-scroll>${list.map(s => `<li><i>${s.r}R${s.turn ? '-' + s.turn : ''}</i><div>${esc(s.text)}${(s.sub || []).map(x => `<small>${esc(x)}</small>`).join('')}</div></li>`).join('') || '<li class="mut">아직 기록이 없어요</li>'}</ul>`;

  /* 규칙 */
  const card = (h, body) => `<section class="card"><h3>${h}</h3>${body}</section>`;
  const ALLY = `<ul><li>게임 시작 전에만, 최대 3팀까지 맺을 수 있고 바꿀 수 없어요.</li><li>게임이 끝나면 동맹끼리 승점을 더해서 똑같이 나눠요. (소수 첫째 자리까지)</li><li>동맹이 많다고 무조건 유리한 건 아니에요!</li></ul>`;
  function rules() {
    return card('게임 목표', `<p><b class="hot">마지막 한 방</b>으로 몬스터의 체력을 0으로 만든 팀이 승점과 전리품을 <b>모두</b> 가져가요. 13마리를 모두 쓰러뜨렸을 때 승점이 가장 높으면 승리! 모두 승점 5점과 단검 1장으로 시작해요.</p>`)
      + card('동맹', ALLY)
      + card('한 라운드는 4단계', `<ol><li><b>승점 나누기</b> 같은 동맹에게만 줄 수 있고, 1점은 남겨야 해요.</li><li><b>공격 순서</b> 승점이 높은 팀부터. 같으면 1라운드는 공 뽑기, 2라운드부터는 지난 라운드에 먼저 공격한 팀이 뒤로 가요.</li><li><b>몰래 고르기</b> 전장 1곳과 무기 1장. 매 라운드 꼭 공격해야 해요.</li><li><b>공격</b> 순서대로 진행! 쓰러진 자리는 대기열 맨 앞 몬스터가 바로 채워요.</li></ol>`)
      + card('비밀과 공개', `<p>${icon('lock')} <b>비밀</b> 몬스터의 남은 체력, 누가 어느 전장을 어떤 무기로 공격했는지</p><p>${icon('horn')} <b>공개</b> 마지막에 쓰러뜨린 팀, 그 팀이 얻은 승점과 전리품</p>`)
      + card('무기', `<div class="wlist">${Object.keys(WEAPONS).map(w => `<div>${icon(w)}<b>${WEAPONS[w].name}</b><i>${WEAPONS[w].atk}</i><small>${WEAPONS[w].desc}</small></div>`).join('')}</div><p class="mut">단검 말고는 모두 한 번 쓰면 사라져요. 독이나 폭탄으로 쓰러져도 그 무기를 쓴 팀이 얻어요.</p>`)
      + card('계산 순서: 얼, 무, 폭, 독!', `<div class="calc">${[['ice', '얼음 풀기'], ['dagger', '무기 공격'], ['bomb', '폭탄 폭발'], ['poison', '독 피해']].map(x => `<div>${icon(x[0])}${x[1]}</div>`).join('<span>▶</span>')}</div><ul><li>독은 쓴 순간 1 피해, 그 뒤로 누구 차례든 1씩 더 깎아요.</li><li>얼음은 3 피해를 주고, 내 다음 차례까지 그 몬스터는 어떤 피해도 받지 않아요.</li><li>시한폭탄은 전장에 설치해요. 그사이 몬스터가 바뀌면 새 몬스터가 맞아요.</li></ul>`)
      + card('피스와 아이템', `<p>${icon('piece')} 피스 1개로 아이템 1개를 살 수 있어요.</p>${Object.keys(ITEMS).map(i => `<p>${icon(i)} <b>${ITEMS[i].name}</b> ${ITEMS[i].desc}</p>`).join('')}<p class="mut">특수 무기와 아이템은 동맹이 아닌 팀과도 주고받을 수 있어요. 승점은 동맹끼리만!</p>`)
      + card('헷갈리는 경우는 이렇게 판정해요', `<ul><li>언 몬스터에게 쓴 독과 얼음은 피해는 0이지만 붙어 있어요. 얼음이 풀리면 독이 다시 깎아요.</li><li>독이 여러 개면 개수만큼 깎이고, 먼저 건 독부터 계산해요.</li><li>내 차례가 왔을 때 전장이 빈칸이면 공격은 헛방이 되고 특수 무기는 사라져요.</li><li>두 팀이 같은 자리로 순서를 바꾸면 원래 순서가 빠른 팀이 먼저, 다음 팀은 바로 뒷자리로 가요.</li></ul>`)
      + card('몬스터 도감', `<div class="dex">${MONSTERS.slice(1).map((M, i) => `<div><em>${String(i + 1).padStart(2, '0')}</em><img src="img/m${i + 1}.webp" alt=""><b>${M.name}</b><span class="hp">${icon('heart')}${M.hp}</span><span class="loots">${loot(i + 1)}</span></div>`).join('')}</div>`);
  }
  const QUIZ = [
    ['공격은 전장 3칸에 있는 몬스터에게만 할 수 있다.', true, '대기열 몬스터는 공격할 수 없어요.'],
    ['체력을 가장 많이 깎은 사람이 승점을 가져간다.', false, '마지막에 쓰러뜨린 사람이 가져가요.'],
    ['승점이 높은 사람부터 먼저 공격한다.', true, '그래서 승점을 넘겨주는 작전도 있어요.'],
    ['수류탄 카드는 쓰고 나서 다시 돌려받는다.', false, '돌려받는 무기는 단검뿐이에요.'],
  ];
  const quiz = ans => card('OX 퀴즈', QUIZ.map((q, i) => `<div class="quiz"><p><b>${i + 1}</b> ${q[0]}</p>${ans[i] === undefined ? `<div class="row"><button class="btn ghost" data-act="quiz" data-i="${i}" data-v="1">${icon('o')} 맞아요</button><button class="btn ghost" data-act="quiz" data-i="${i}" data-v="0">${icon('x')} 아니에요</button></div>` : `<p class="${ans[i] === q[1] ? 'good' : 'badt'}">${ans[i] === q[1] ? '정답!' : '아쉬워요!'} ${q[2]}</p>`}</div>`).join(''));

  /* 시계: 받은 순간의 남은 시간을 기준으로 각자 센다 */
  let clock = { left: 0, at: 0, running: false, total: 0 };
  const setClock = t => { clock = { left: t.left, at: Date.now(), running: t.running, total: t.total }; tick(); };
  const leftNow = () => Math.max(0, clock.running ? clock.left - (Date.now() - clock.at) : clock.left);
  function tick() {
    const s = Math.ceil(leftNow() / 1000), txt = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    document.querySelectorAll('[data-timer]').forEach(e => {
      e.hidden = !clock.total;
      e.textContent = s ? txt + (clock.running ? '' : ' 멈춤') : '시간 끝!';
      e.classList.toggle('hurry', clock.running && s <= 30);
    });
  }
  setInterval(tick, 250);

  window.UI = { $, esc, icon, mount, toast, dialog, confirm, ghost, P, tag, loot, PHASES, fieldCard, fields, queue, order, scores, logs, kills, lastText, result, replay, card, ALLY, rules, quiz, setClock, leftNow, tick };
})();
