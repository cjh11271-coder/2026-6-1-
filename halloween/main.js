/** 첫 화면과 메뉴 이동 */
(function () {
  'use strict';
  const { $, mount, toast } = UI;
  const app = $('#app');
  const acts = {}; // data-act 이름 → 함수(버튼, 이벤트)
  let page = null, answers = {};
  window.App = { acts, app, go, root: () => { app.innerHTML = ''; app._html = null; return app; } };

  function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
  function route() {
    if (page && page.leave) page.leave();
    const h = location.hash;
    document.body.className = 'p-' + (h.slice(1) || 'home');
    page = h === '#teacher' ? Teacher : h === '#board' ? Board : h === '#student' ? Student : h === '#rules' ? Rules : Home;
    window.scrollTo(0, 0);
    page.enter();
  }
  const Home = {
    enter() {
      mount(App.root(), `<main class="home-wrap"><div class="title"><span class="pill">우리 반 두뇌 서바이벌</span><h1>핼러윈 몬스터</h1><p>몬스터를 쓰러뜨리고 승점을 모으는 게임</p></div>
        <nav class="menu"><a class="btn big" href="#student">학생용</a><a class="btn big purple" href="#teacher">교사용</a><div class="row"><a class="btn ghost" href="#rules">규칙과 OX 퀴즈</a><a class="btn ghost" href="#board">전광판</a></div></nav></main>`);
    },
  };
  const Rules = {
    enter() { App.root(); this.draw(); },
    draw() { mount(app, `<main class="narrow"><header class="top"><a class="btn ghost sm" href="#">◀ 처음으로</a><h2>규칙</h2></header>${UI.rules()}${UI.quiz(answers)}</main>`); },
  };
  acts.quiz = b => { answers[b.dataset.i] = b.dataset.v === '1'; page === Rules ? Rules.draw() : Student.draw(); };
  window.QuizAnswers = () => answers;

  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const f = acts[b.dataset.act];
    if (!f) return;
    e.preventDefault();
    try { await f(b, e); } catch (err) { toast(err.message, true); }
  });
  document.addEventListener('submit', async e => {
    const f = e.target.closest('form[data-submit]');
    if (!f) return;
    e.preventDefault();
    try { await acts[f.dataset.submit](f, e); } catch (err) { toast(err.message, true); }
  });
  window.addEventListener('hashchange', route);
  if (new URLSearchParams(location.search).get('room') && !location.hash) history.replaceState(null, '', location.search + '#student');
  if (!window.crypto || !crypto.subtle) app.innerHTML = '<main class="narrow"><section class="card"><h3>이 주소에서는 게임을 할 수 없어요</h3><p>https:// 로 시작하는 주소로 들어와 주세요.</p></section></main>';
  else route();
})();
