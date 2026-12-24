/**
 * 통신: 선생님 브라우저가 게임 서버 역할을 하고, 공개 MQTT 중계 서버로 학생 기기와 주고받는다.
 * - 중계 서버 여러 곳에 동시에 연결해서 한 곳이 막혀도 이어진다. (중복은 걸러 냄)
 * - 공개 정보는 방 전체에 한 번만 보내고(선생님 서명을 붙여 가짜를 막는다),
 *   비밀은 내용이 바뀐 기기에만 보낸다. 기기마다 다른 열쇠(ECDH)로 암호화되어 다른 학생이나 중계 서버가 볼 수 없다.
 */
(function () {
  'use strict';
  // 443 포트는 보통 웹사이트와 같은 문이라 학교 방화벽에서도 잘 열린다. 나머지는 다른 포트를 쓴다.
  const RELAYS = [
    { name: 'shiftr.io', url: 'wss://public.cloud.shiftr.io:443/', username: 'public', password: 'public' },
    { name: 'TBMQ', url: 'wss://demo.tbmq.io:443/mqtt', username: 'demo' },
    { name: 'Eclipse', url: 'wss://mqtt.eclipseprojects.io:443/mqtt' },
    { name: 'EMQX', url: 'wss://broker.emqx.io:8084/mqtt' },
    { name: 'HiveMQ', url: 'wss://broker.hivemq.com:8884/mqtt' },
    { name: 'Mosquitto', url: 'wss://test.mosquitto.org:8081/mqtt' },
  ];
  const q = new URLSearchParams(location.search);
  // 개발용: 내 컴퓨터에서 띄운 중계 서버로 시험하기 (?relay=ws://localhost:9001,ws://localhost:9002)
  const custom = (q.get('relay') || '').split(',').filter(u => /^ws:\/\/(localhost|127\.0\.0\.1):\d+$/.test(u));
  const relays = custom.length ? custom.map(url => ({ name: url.slice(5), url })) : RELAYS;

  const C = crypto.subtle, enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = buf => { let s = ''; new Uint8Array(buf).forEach(b => { s += String.fromCharCode(b); }); return btoa(s); };
  const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  const randId = () => hex(crypto.getRandomValues(new Uint8Array(8)));
  const sha = async s => hex(await C.digest('SHA-256', enc.encode(s)));

  /** 방 코드 → 중계 서버에서 쓸 주소와 열쇠 */
  async function roomKeys(code) {
    const base = await C.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await C.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('halloween-monster-v2'), iterations: 200000 }, base, 384));
    return { topic: 'hwmon/' + hex(bits.slice(0, 16)), key: await C.importKey('raw', bits.slice(16), 'AES-GCM', false, ['encrypt', 'decrypt']) };
  }
  const EC = { name: 'ECDH', namedCurve: 'P-256' };
  async function newKeys() {
    const k = await C.generateKey(EC, true, ['deriveKey']);
    return { priv: await C.exportKey('jwk', k.privateKey), pub: b64(await C.exportKey('raw', k.publicKey)) };
  }
  async function shared(privJwk, pubB64) {
    const priv = await C.importKey('jwk', privJwk, EC, false, ['deriveKey']);
    const pub = await C.importKey('raw', un64(pubB64), EC, false, []);
    return C.deriveKey({ name: 'ECDH', public: pub }, priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  // 서명: 방 코드를 아는 사람 누구나 방 전체에 보낼 수는 있으므로, 선생님이 보낸 것인지 확인한다
  const DS = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };
  const signer = k => C.importKey('jwk', { kty: k.kty, crv: k.crv, x: k.x, y: k.y, d: k.d, ext: true }, DS, false, ['sign']);
  const checker = pub => C.importKey('raw', un64(pub), DS, false, ['verify']);
  async function seal(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { v: b64(iv), c: b64(await C.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)))) };
  }
  const unseal = async (key, m) => JSON.parse(dec.decode(await C.decrypt({ name: 'AES-GCM', iv: un64(m.v) }, key, un64(m.c))));

  /* 가려진 탭에서도 느려지지 않는 타이머. 전체 화면 전광판에 교사용 창이 가려지면 보통 타이머는 1초 넘게 늦어진다.
     보통 타이머와 워커 타이머를 함께 걸고 먼저 울린 쪽을 쓴다. 휴대폰이 워커를 멈춰 버려도 끊기지 않는다. */
  let worker, lastId = 0; const due = {};
  /** setTimeout처럼 한 번. 취소하는 함수를 돌려준다 */
  function later(ms, fn) {
    if (worker === undefined) {
      try {
        worker = new Worker(URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data[0]),e.data[1])'], { type: 'text/javascript' })));
        worker.onmessage = e => { if (due[e.data]) due[e.data](); };
      } catch (e) { worker = null; }
    }
    const id = ++lastId, stop = () => { clearTimeout(t); delete due[id]; }, go = () => { if (due[id]) { stop(); fn(); } }, t = setTimeout(go, ms);
    due[id] = go; if (worker) worker.postMessage([id, ms]);
    return stop;
  }
  /** setInterval처럼 되풀이 */
  function every(ms, fn) {
    let on = true, stop;
    const go = () => { stop = later(ms, () => { if (on) { go(); fn(); } }); };
    go(); return () => { on = false; stop(); };
  }

  /* 한꺼번에 30개까지는 바로, 그다음은 1초에 60개씩 보낸다. 1초에 100개를 넘기면 끊어 버리는 중계 서버가 있다. */
  const BURST = 30, RATE = 60;
  class Relay {
    constructor(topics, onMessage, onStatus) {
      this.topics = topics; this.onMessage = onMessage; this.onStatus = onStatus; this.q = []; this.left = BURST; this.at = Date.now();
      this.seen = new Set(); this.up = new Set(); this.closed = false; this.clients = [];
      relays.forEach((r, i) => this.open(i));
    }
    open(i) {
      const r = relays[i], c = mqtt.connect(r.url, { clientId: 'hw' + randId(), clean: true, keepalive: 30, reconnectPeriod: 3000, connectTimeout: 10000, username: r.username, password: r.password });
      this.clients[i] = c;
      const mine = () => this.clients[i] === c; // renew()로 버린 연결의 뒤늦은 소식은 무시
      c.on('connect', () => c.subscribe(this.topics, { qos: 0 }, err => { if (!err && mine()) { this.up.add(i); this.onStatus(this.up.size); } }));
      c.on('close', () => { if (mine() && this.up.delete(i)) this.onStatus(this.up.size); });
      c.on('error', () => {});
      c.on('message', (topic, buf) => {
        let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
        if (!m || typeof m.i !== 'string' || this.seen.has(m.i)) return;
        this.seen.add(m.i);
        if (this.seen.size > 3000) this.seen = new Set(Array.from(this.seen).slice(-1500));
        if (!this.closed) this.onMessage(topic, m);
      });
    }
    pub(topic, msg) { this.q.push([topic, JSON.stringify(Object.assign({ i: randId() }, msg))]); this.flow(); }
    flow() {
      const n = Date.now(); this.left = Math.min(BURST, this.left + Math.max(0, n - this.at) * RATE / 1000); this.at = n;
      for (; this.q.length && this.left >= 1; this.left--) { const m = this.q.shift(); this.clients.forEach(c => { if (c.connected) c.publish(m[0], m[1], { qos: 0 }); }); }
      if (this.q.length) { if (!this.ft) this.ft = later(40, () => { this.ft = null; this.flow(); }); }
      else if (this.closed) this.clients.forEach(c => c.end());
    }
    list() { return relays.map((r, i) => ({ name: r.name, up: this.up.has(i) })); }
    /** 끊긴 줄 모르고 붙들고 있는 연결을 버리고 새로 맺는다. (옛 연결이 닫히기를 기다리면 40초도 넘게 걸린다) */
    renew() {
      if (this.closed) return;
      const old = this.clients.slice(); this.up.clear();
      old.forEach((c, i) => { this.open(i); c.end(true); });
      this.onStatus(0);
    }
    /** soft: 남은 것을 다 보낸 다음 닫는다 */
    close(soft) { this.closed = true; if (soft) this.flow(); else { this.q = []; this.clients.forEach(c => c.end(true)); } }
  }

  /** 선생님 쪽. api: { pub()→공개 정보, me(pid)→그 팀만 볼 내용, act(devId, a, pid)→{pid?} 또는 Error, changed() } */
  class Host {
    constructor(saved, api, onStatus) {
      this.code = saved.code; this.keys = saved.keys; this.devices = saved.devices; // devId → {pid, pub, acks}
      this.api = api; this.onStatus = onStatus; this.live = {}; this.count = 0; this.n = this.pn = this.boot = Date.now(); this.stop = [];
    }
    async start() {
      this.room = await roomKeys(this.code); this.signer = await signer(this.keys.priv);
      this.relay = new Relay([this.room.topic + '/h'], (t, m) => this.recv(m), n => { this.count = n; this.onStatus(n); this.beacon(); this.push(); });
      let last = Date.now();
      this.stop = [every(4000, () => { // 오래 멈춰 있었다면 컴퓨터가 잠들었다 깬 것
        const n = Date.now(); if (n - last > 20000) this.relay.renew(); last = n; this.beacon();
      }), every(1000, () => { // 받았다는 답이 없는 기기에는 다시 보낸다
        const n = Date.now();
        for (const id in this.live) { const L = this.live[id]; if (L.got !== L.sent && n - L.at > 2500 && n - L.seen < 15000) this.send(id, true); }
      }), every(5000, () => this.onStatus(this.count))];
      return this;
    }
    list() { return this.relay ? this.relay.list() : []; }
    async pack(obj) { const m = await seal(this.room.key, obj); m.s = b64(await C.sign(SIG, this.signer, enc.encode(m.v + m.c))); return m; }
    /** 방 전체에 알리기 */
    async cast(obj) { const m = await this.pack(obj); if (this.relay) this.relay.pub(this.room.topic + '/b', m); }
    /** 4초마다 '여기 있어요'. 마지막으로 보낸 공개 정보의 번호를 함께 알려서, 놓친 기기가 바로 알아챈다 */
    beacon() { return this.cast({ pub: this.keys.pub, boot: this.boot, last: this.sentPn || 0 }); }
    async dev(pub) {
      const id = (await sha(pub)).slice(0, 24);
      if (!this.live[id]) this.live[id] = { key: await shared(this.keys.priv, pub), seen: 0, sent: 0, got: 0, at: 0, fails: 0, until: 0, view: '' };
      if (!this.devices[id]) this.devices[id] = { pid: null, pub };
      return id;
    }
    recv(m) { this.line = (this.line || Promise.resolve()).then(() => this.handle(m)); return this.line; } // 한 번에 하나씩 차례대로
    async handle(m) {
      try {
        if (!this.relay) return;
        if (m.k) { // 방을 찾는 기기에게 바로 대답. 여럿이 한꺼번에 물으면 한 번만
          await unseal(this.room.key, m);
          if (!this.kt) this.kt = later(50, () => { this.kt = null; if (this.relay) this.beacon(); });
          return;
        }
        if (typeof m.d !== 'string' || m.d.length > 100) return;
        const id = await this.dev(m.d), L = this.live[id], D = this.devices[id], b = await unseal(L.key, m);
        L.seen = Date.now(); L.got = b.n;
        // 처리한 요청은 게임과 함께 저장해서, 새로고침한 뒤 같은 요청이 다시 와도 두 번 하지 않는다
        const acks = D.acks = D.acks || {}; let did = false;
        if (b.a && typeof b.mid === 'string' && !(b.mid in acks)) {
          let res = '';
          try {
            const r = this.api.act(id, b.a, D.pid, L);
            if (r && r.pid !== undefined) D.pid = r.pid;
            if (r && r.msg) res = r.msg;
          } catch (e) { res = '!' + e.message; }
          acks[b.mid] = res;
          const ks = Object.keys(acks); if (ks.length > 12) delete acks[ks[0]];
          did = true; this.api.changed();
        }
        if (did) this.send(id, true, true); // 요청한 기기에는 답과 바뀐 내용을 한꺼번에
        else { if (!b.n || !L.view || (b.n !== L.sent && L.seen - L.at > 1000)) this.send(id, true); if (b.p !== this.pn) this.flush(); }
      } catch (e) { /* 해독할 수 없는 메시지는 무시 */ }
    }
    next() { this.n = Math.max(this.n + 1, Date.now()); return this.n; }
    /** 게임이 바뀌었을 때 */
    push() { this.pn = this.next(); this.flush(); }
    /** 잠깐 모았다가 공개 정보는 방 전체에 한 번, 비밀은 달라진 기기에만 보낸다 */
    flush() {
      if (this.ft) return;
      this.ft = later(40, () => {
        this.ft = null; if (!this.relay) return;
        const pn = this.pn; this.cast({ p: this.api.pub(), pn }).then(() => { this.sentPn = pn; });
        for (const id in this.live) if (Date.now() - this.live[id].seen < 40000) this.send(id);
      });
    }
    async send(id, force, all) {
      const L = this.live[id], D = this.devices[id], body = { me: this.api.me(D.pid), ack: Object.fromEntries(Object.entries(D.acks || {}).slice(-6)) };
      const s = JSON.stringify(body);
      if (!force && s === L.view) return;
      L.view = s; body.n = L.sent = this.next(); L.at = Date.now();
      if (all) { body.p = this.api.pub(); body.pn = this.pn; }
      const m = await seal(L.key, body);
      if (this.relay) this.relay.pub(this.room.topic + '/d/' + id, m);
    }
    online(pid) { return Object.keys(this.live).filter(id => this.devices[id].pid === pid && Date.now() - this.live[id].seen < 20000).length; }
    kick(pid) { for (const id in this.devices) if (this.devices[id].pid === pid) this.devices[id].pid = null; }
    /** 방을 닫고, 기다리던 학생 화면에 알린다 */
    async close() {
      this.stop.forEach(f => f());
      const r = this.relay; this.relay = null;
      if (r) { r.pub(this.room.topic + '/b', await this.pack({ pub: this.keys.pub, boot: this.boot, bye: 1 })); r.close(true); }
    }
  }

  /** 학생 쪽 */
  class Client {
    constructor(code, keys, cb) { this.code = code; this.keys = keys; this.cb = cb; this.n = this.pn = 0; this.wait = {}; this.heard = this.again = this.last = this.woke = this.fresh = 0; }
    async start() {
      this.id = (await sha(this.keys.pub)).slice(0, 24);
      this.room = await roomKeys(this.code);
      this.relay = new Relay([this.room.topic + '/b', this.room.topic + '/d/' + this.id], (t, m) => this.recv(t, m), n => { this.cb.status(n); if (this.key) this.hi(); else if (n) this.knock(); });
      let last = Date.now();
      this.stop = [every(5000, () => this.hi()), every(2500, () => { for (const mid in this.wait) this.post(mid); }), every(2000, () => {
        const n = Date.now();
        // 화면이 꺼졌다 켜졌거나, 와이파이가 바뀌는 등으로 한동안 아무 소식이 없을 때
        if (n - last > 10000 || (this.heard && n - this.heard > 12000 && n > this.again)) { this.again = n + 30000; this.wake(); }
        last = n; if (this.behind()) this.hi(); this.cb.heard(this.heard);
      })];
      return this;
    }
    /** 휴대폰을 다시 켰을 때: 바로 말을 걸어 보고, 3초 안에 대답이 없으면 연결을 새로 맺는다 */
    wake() {
      const t = Date.now(); if (!this.relay || t - this.woke < 500) return; // 깨우는 신호는 여러 개가 한꺼번에 오기도 한다
      this.woke = t; this.knock(); this.hi();
      later(3000, () => { if (this.heard < t && this.fresh < t) { this.fresh = Date.now(); this.relay.renew(); } });
    }
    recv(t, m) { this.line = (this.line || Promise.resolve()).then(() => this.handle(t, m)); return this.line; }
    async knock() { this.relay.pub(this.room.topic + '/h', Object.assign({ k: 1 }, await seal(this.room.key, {}))); }
    async handle(t, m) {
      try {
        if (t.endsWith('/b')) {
          const b = await unseal(this.room.key, m);
          if (!this.check && !b.pub) return;
          const k = this.check || await checker(b.pub); // 처음 만난 선생님만 믿는다
          if (!(await C.verify(SIG, k, un64(m.s), enc.encode(m.v + m.c)))) return;
          if (!this.check) { this.key = await shared(this.keys.priv, b.pub); this.check = k; }
          if (b.bye) { this.cb.bye(); return; }
          this.heard = Date.now();
          if (b.p) { if (this.put(b)) { clearTimeout(this.vt); this.vt = setTimeout(() => this.show(), 30); } } // 곧이어 올 우리 팀 내용과 함께 그린다
          else if (b.boot !== this.boot) { this.boot = b.boot; this.n = this.pn = 0; this.hi(); } // 처음이거나 선생님 화면이 새로 열렸을 때
          else { this.last = b.last; if (this.behind()) setTimeout(() => { if (this.behind()) this.hi(); }, Math.random() * 400); } // 한꺼번에 몰리지 않게 조금씩 어긋나게 묻는다
          return;
        }
        if (!this.key) return;
        const v = await unseal(this.key, m);
        this.heard = Date.now();
        if (v.n <= this.n) return;
        this.n = v.n; this.me = v.me; this.put(v);
        for (const mid in v.ack) if (this.wait[mid]) { const w = this.wait[mid]; delete this.wait[mid]; w.done(v.ack[mid]); }
        this.show();
        clearTimeout(this.ct); this.ct = setTimeout(() => this.hi(), 300 + Math.random() * 300); // 잘 받았다고 알린다
      } catch (e) { /* 무시 */ }
    }
    behind() { return this.last > this.pn; } // 놓친 소식이 있는가
    /** 공개 정보 받아 두기. 이미 받은 것이나 옛것이면 false */
    put(b) { if (!b.p || b.pn <= this.pn) return false; this.pn = b.pn; this.p = b.p; return true; }
    show() { clearTimeout(this.vt); if (this.p && this.me !== undefined && !this.relay.closed) this.cb.view({ pub: this.p, me: this.me }); }
    async out(o) { if (this.key) this.relay.pub(this.room.topic + '/h', Object.assign({ d: this.keys.pub }, await seal(this.key, Object.assign({ n: this.n, p: this.pn }, o)))); }
    hi() { this.out({}); }
    post(mid) { this.out({ mid, a: this.wait[mid].a }); }
    /** 선생님 컴퓨터가 받았다고 답할 때까지 다시 보낸다. 오류 메시지는 '!'로 시작 */
    act(a) { return new Promise(done => { const mid = randId(); this.wait[mid] = { a, done }; this.post(mid); }); }
    close() { (this.stop || []).forEach(f => f()); if (this.relay) this.relay.close(); }
  }

  window.Net = { Host, Client, newKeys, sha, every, relayCount: relays.length };
})();
