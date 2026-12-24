/**
 * 중계 서버를 믿지 않아도 되도록 모든 내용을 잠가서 보낸다.
 *
 * - 방 열쇠: 방 번호에서 만든다. "선생님 화면이 여기 있다"는 신호에만 쓴다.
 * - 짝 열쇠: 선생님 화면과 기기 한 대만 아는 열쇠(ECDH). 신분처럼 그 학생만 볼 내용에 쓴다.
 * - 공개 열쇠: 방에 들어온 기기들이 짝 열쇠로 건네받는다. 모두에게 같은 내용을 한 번만 보낼 때 쓴다.
 */
import { deflateSync, inflateSync } from 'fflate';

const C = globalThis.crypto?.subtle;
const EC = { name: 'ECDH', namedCurve: 'P-256' };
const IV = 12;
/** 공개 키의 길이 */
export const PUB = 65;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const toBase64 = (data: Uint8Array): string => {
  let s = '';
  for (const b of data) s += String.fromCharCode(b);
  return btoa(s);
};
export const fromBase64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (data: Uint8Array): string => Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('');
export const randomBytes = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));

const aes = (raw: Uint8Array): Promise<CryptoKey> => C.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

/** 방 번호로 만드는, 중계 서버에서 만날 자리와 방 열쇠 */
export async function roomKeys(code: string): Promise<{ topic: string; key: CryptoKey }> {
  const base = await C.importKey('raw', encoder.encode(code), 'PBKDF2', false, ['deriveBits']);
  const salt = encoder.encode('corrupt-police/room/1');
  const bits = new Uint8Array(await C.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 150_000 }, base, 384));
  return { topic: `cpolice/${hex(bits.subarray(0, 16))}`, key: await aes(bits.slice(16)) };
}

/** 선생님 화면의 열쇠. 새로고침해도 같은 방으로 알아보도록 방과 함께 저장한다. */
export interface HostKeys {
  pub: string;
  priv: JsonWebKey;
  /** 공개 열쇠 */
  shared: string;
}

export async function newHostKeys(): Promise<HostKeys> {
  const pair = await C.generateKey(EC, true, ['deriveKey']);
  return {
    pub: toBase64(new Uint8Array(await C.exportKey('raw', pair.publicKey))),
    priv: await C.exportKey('jwk', pair.privateKey),
    shared: toBase64(randomBytes(32)),
  };
}

export const importPrivate = (jwk: JsonWebKey): Promise<CryptoKey> => C.importKey('jwk', jwk, EC, false, ['deriveKey']);
export const importShared = (key: string): Promise<CryptoKey> => aes(fromBase64(key));

/** 기기의 열쇠. 화면을 열 때마다 새로 만들고 저장하지 않는다. */
export async function newDeviceKeys(): Promise<{ pub: Uint8Array; priv: CryptoKey }> {
  const pair = await C.generateKey(EC, false, ['deriveKey']);
  return { pub: new Uint8Array(await C.exportKey('raw', pair.publicKey)), priv: pair.privateKey };
}

export async function pairKey(priv: CryptoKey, pub: Uint8Array): Promise<CryptoKey> {
  const other = await C.importKey('raw', pub, EC, false, []);
  return C.deriveKey({ name: 'ECDH', public: other }, priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function deviceId(pub: Uint8Array): Promise<string> {
  return hex(new Uint8Array(await C.digest('SHA-256', pub)).subarray(0, 10));
}

/** 이보다 길면 줄여서 보낸다 */
const SQUEEZE = 160;
/** 길이로 내용을 짐작할 수 없도록 이 단위로 맞춘다 */
const BLOCK = 256;

function pack(value: unknown, padded: boolean): Uint8Array {
  const text = encoder.encode(JSON.stringify(value));
  const squeezed = text.length > SQUEEZE;
  const body = squeezed ? deflateSync(text) : text;
  const used = 5 + body.length;
  const out = new Uint8Array(padded ? Math.ceil(used / BLOCK) * BLOCK : used);
  out[0] = squeezed ? 1 : 0;
  new DataView(out.buffer).setUint32(1, body.length);
  out.set(body, 5);
  return out;
}

function unpack(data: Uint8Array): unknown {
  const length = new DataView(data.buffer, data.byteOffset).getUint32(1);
  const body = data.subarray(5, 5 + length);
  return JSON.parse(decoder.decode(data[0] ? inflateSync(body) : body));
}

/**
 * 메시지의 모양: [종류 1칸][IV 12칸][앞에 붙일 것][잠근 내용]
 * IV 는 메시지마다 다르므로, 여러 중계 서버로 온 같은 메시지를 알아보는 데에도 쓴다.
 */
export async function seal(key: CryptoKey, kind: number, value: unknown, opt: { head?: Uint8Array; padded?: boolean } = {}): Promise<Uint8Array> {
  const head = opt.head ?? new Uint8Array();
  const iv = randomBytes(IV);
  const additionalData = Uint8Array.of(kind);
  const body = new Uint8Array(await C.encrypt({ name: 'AES-GCM', iv, additionalData }, key, pack(value, opt.padded ?? false)));
  const out = new Uint8Array(1 + IV + head.length + body.length);
  out[0] = kind;
  out.set(iv, 1);
  out.set(head, 1 + IV);
  out.set(body, 1 + IV + head.length);
  return out;
}

export const ivOf = (message: Uint8Array): string => hex(message.subarray(1, 1 + IV));
export const headOf = (message: Uint8Array, length: number): Uint8Array => message.slice(1 + IV, 1 + IV + length);

/** 열 수 없으면(열쇠가 다르거나 내용이 바뀌었으면) 오류를 던진다 */
export async function unseal(key: CryptoKey, message: Uint8Array, headLength = 0): Promise<unknown> {
  const iv = message.slice(1, 1 + IV);
  const additionalData = message.slice(0, 1);
  return unpack(new Uint8Array(await C.decrypt({ name: 'AES-GCM', iv, additionalData }, key, message.slice(1 + IV + headLength))));
}
