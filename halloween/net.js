/**
 * 통신: 선생님 브라우저가 게임 서버 역할을 하고, 공개 MQTT 중계 서버로 학생 기기와 주고받는다.
 * - 중계 서버 여러 곳에 동시에 연결해서 한 곳이 막혀도 이어진다. (중복은 걸러 냄)
 * - 학생별 내용은 기기마다 다른 열쇠(ECDH)로 암호화되어 다른 학생이나 중계 서버가 볼 수 없다.
 */
(function () {
  'use strict';
  const RELAYS = [
    'wss://mqtt.eclipseprojects.io:443/mqtt',
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt',
  ];
  const q = new URLSearchParams(location.search);
  // 개발용: 내 컴퓨터에서 띄운 중계 서버로 시험하기 (?relay=ws://localhost:9001,ws://localhost:9002)
  const custom = (q.get('relay') || '').split(',').filter(u => /^ws:\/\/(localhost|127\.0\.0\.1):\d+$/.test(u));
  const urls = custom.length ? custom : RELAYS;

  const C = crypto.subtle, enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = buf => { let s = ''; new Uint8Array(buf).forEach(b => { s += String.fromCharCode(b); }); return btoa(s); };
  const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  const randId = () => hex(crypto.getRandomValues(new Uint8Array(8)));
  const sha = async s => hex(await C.digest('SHA-256', enc.encode(s)));

  /** 방 코드 → 중계 서버에서 쓸 주소와 열쇠 */
  async function roomKeys(code) {
    const base = await C.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await C.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('halloween-monster-v1'), iterations: 200000 }, base, 384));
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
  async function seal(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { v: b64(iv), c: b64(await C.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)))) };
  }
  const unseal = async (key, m) => JSON.parse(dec.decode(await C.decrypt({ name: 'AES-GCM', iv: un64(m.v) }, key, un64(m.c))));

  class Relay {
    constructor(topics, onMessage, onStatus) {
      this.seen = new Set(); this.up = new Set(); this.closed = false;
      this.clients = urls.map((url, i) => {
        const c = mqtt.connect(url, { clientId: 'hw' + randId(), clean: true, keepalive: 30, reconnectPeriod: 3000, connectTimeout: 10000 });
        c.on('connect', () => c.subscribe(topics, { qos: 0 }, err => { if (!err) { this.up.add(i); onStatus(this.up.size, urls.length); } }));
        c.on('close', () => { if (this.up.delete(i)) onStatus(this.up.size, urls.length); });
        c.on('error', () => {});
        c.on('message', (topic, buf) => {
          let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
          if (!m || typeof m.i !== 'string' || this.seen.has(m.i)) return;
          this.seen.add(m.i);
          if (this.seen.size > 3000) this.seen = new Set(Array.from(this.seen).slice(-1500));
          if (!this.closed) onMessage(topic, m);
        });
        return c;
      });
    }
    pub(topic, msg) {
      const s = JSON.stringify(Object.assign({ i: randId() }, msg));
      this.clients.forEach(c => { if (c.connected) c.publish(topic, s, { qos: 0 }); });
    }
    close() { this.closed = true; this.clients.forEach(c => c.end(true)); }
  }

  /** 브라우저 탭이 가려져도 느려지지 않는 타이머 */
  let worker = null; const ticks = [];
  function every(ms, fn) {
    if (!worker) {
      try {
        worker = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),250)'], { type: 'text/javascript' })));
        worker.onmessage = () => { const n = Date.now(); ticks.forEach(t => { if (n >= t.at) { t.at = n + t.ms; t.fn(); } }); };
      } catch (e) { worker = { none: 1 }; }
    }
    if (worker.none) { const id = setInterval(fn, ms); return () => clearInterval(id); }
    const t = { ms, fn, at: Date.now() + ms }; ticks.push(t);
    return () => { const i = ticks.indexOf(t); if (i >= 0) ticks.splice(i, 1); };
  }

  /** 선생님 쪽. api: { view(pid)→보낼 내용, act(devId, a, pid)→{pid?} 또는 Error } */
  class Host {
    constructor(saved, api, onStatus) {
      this.code = saved.code; this.keys = saved.keys; this.devices = saved.devices; // devId → {pid, pub}
      this.api = api; this.onStatus = onStatus; this.live = {}; this.count = 0; this.n = this.boot = Date.now();
    }
    async start() {
      this.room = await roomKeys(this.code);
      this.relay = new Relay([this.room.topic + '/h'], (t, m) => this.recv(m), (n, all) => { this.count = n; this.onStatus(n, all); this.beacon(); this.push(); });
      this.stop = [every(4000, () => this.beacon()), every(5000, () => this.onStatus(this.count, urls.length))];
      return this;
    }
    async beacon() { this.relay && this.relay.pub(this.room.topic + '/b', await seal(this.room.key, { pub: this.keys.pub, boot: this.boot })); }
    async dev(pub) {
      const id = (await sha(pub)).slice(0, 24);
      if (!this.live[id]) this.live[id] = { key: await shared(this.keys.priv, pub), seen: 0, sent: 0, fails: 0, until: 0, acks: {}, view: '' };
      if (!this.devices[id]) this.devices[id] = { pid: null, pub };
      return id;
    }
    recv(m) { this.line = (this.line || Promise.resolve()).then(() => this.handle(m)); return this.line; } // 한 번에 하나씩 차례대로
    async handle(m) {
      try {
        if (m.k) { await unseal(this.room.key, m); this.beacon(); return; } // 방을 찾는 기기에게 바로 대답
        if (typeof m.d !== 'string' || m.d.length > 100) return;
        const id = await this.dev(m.d), L = this.live[id], b = await unseal(L.key, m);
        L.seen = Date.now();
        if (b.a && typeof b.mid === 'string' && !(b.mid in L.acks)) {
          let res = '';
          try {
            const r = this.api.act(id, b.a, this.devices[id].pid, L);
            if (r && r.pid !== undefined) this.devices[id].pid = r.pid;
            if (r && r.msg) res = r.msg;
          } catch (e) { res = '!' + e.message; }
          L.acks[b.mid] = res;
          const ks = Object.keys(L.acks); if (ks.length > 60) delete L.acks[ks[0]];
          L.view = '';
          this.api.changed();
        }
        if (b.n !== L.sent || !L.view) this.send(id, true);
      } catch (e) { /* 해독할 수 없는 메시지는 무시 */ }
    }
    push() { clearTimeout(this.pt); this.pt = setTimeout(() => { for (const id in this.live) if (Date.now() - this.live[id].seen < 40000) this.send(id); }, 40); }
    async send(id, force) {
      const L = this.live[id], body = this.api.view(this.devices[id].pid);
      body.ack = Object.fromEntries(Object.entries(L.acks).slice(-6));
      const s = JSON.stringify(body);
      if (!force && s === L.view) return;
      L.view = s; body.n = L.sent = this.n = Math.max(this.n + 1, Date.now());
      this.relay.pub(this.room.topic + '/d/' + id, await seal(L.key, body));
    }
    online(pid) { return Object.keys(this.live).filter(id => this.devices[id].pid === pid && Date.now() - this.live[id].seen < 20000).length; }
    kick(pid) { for (const id in this.devices) if (this.devices[id].pid === pid) this.devices[id].pid = null; }
    close() { this.stop.forEach(f => f()); this.relay.close(); this.relay = null; this.push = () => {}; }
  }

  /** 학생 쪽 */
  class Client {
    constructor(code, keys, cb) { this.code = code; this.keys = keys; this.cb = cb; this.n = 0; this.wait = {}; this.heard = 0; }
    async start() {
      this.id = (await sha(this.keys.pub)).slice(0, 24);
      this.room = await roomKeys(this.code);
      this.relay = new Relay([this.room.topic + '/b', this.room.topic + '/d/' + this.id], (t, m) => this.recv(t, m), n => { this.cb.status(n); if (this.key) this.hi(); else if (n) this.knock(); });
      this.stop = [every(7000, () => this.hi()), every(2500, () => { for (const mid in this.wait) this.post(mid); }), every(2000, () => this.cb.heard(this.heard))];
      return this;
    }
    recv(t, m) { this.line = (this.line || Promise.resolve()).then(() => this.handle(t, m)); return this.line; }
    async knock() { this.relay.pub(this.room.topic + '/h', Object.assign({ k: 1 }, await seal(this.room.key, {}))); }
    async handle(t, m) {
      try {
        if (t.endsWith('/b')) {
          const b = await unseal(this.room.key, m);
          if (!this.hostPub) {
            this.key = await shared(this.keys.priv, b.pub); this.hostPub = b.pub;
          }
          if (b.pub !== this.hostPub) return;
          this.heard = Date.now();
          if (b.boot !== this.boot) { this.boot = b.boot; this.hi(); } // 처음이거나 선생님 화면이 새로 열렸을 때
          return;
        }
        if (!this.key) return;
        const v = await unseal(this.key, m);
        this.heard = Date.now();
        if (v.n <= this.n) return;
        this.n = v.n;
        for (const mid in v.ack) if (this.wait[mid]) { const w = this.wait[mid]; delete this.wait[mid]; w.done(v.ack[mid]); }
        this.cb.view(v);
      } catch (e) { /* 무시 */ }
    }
    async out(o) { if (this.key) this.relay.pub(this.room.topic + '/h', Object.assign({ d: this.keys.pub }, await seal(this.key, Object.assign({ n: this.n }, o)))); }
    hi() { this.out({}); }
    post(mid) { this.out({ mid, a: this.wait[mid].a }); }
    /** 선생님 컴퓨터가 받았다고 답할 때까지 다시 보낸다. 오류 메시지는 '!'로 시작 */
    act(a) { return new Promise(done => { const mid = randId(); this.wait[mid] = { a, done }; this.post(mid); }); }
    close() { this.stop.forEach(f => f()); this.relay.close(); }
  }

  window.Net = { Host, Client, newKeys, sha, every, relayCount: urls.length };
})();
