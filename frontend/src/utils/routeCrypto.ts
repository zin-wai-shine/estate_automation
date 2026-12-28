/**
 * Synchronous authenticated route ID encryption for clean, tamper-resistant URLs.
 * Uses pure-TS SHA-256 CTR stream encryption + 6-byte MAC authentication tag encoded
 * as URL-safe Base64url with domain-separated prefixes (`wf_`, `wg_`).
 */

export type RouteTokenScope = 'workflow' | 'workflow-group';

const SCOPE_PREFIX: Record<RouteTokenScope, string> = {
  workflow: 'wf_',
  'workflow-group': 'wg_',
};

const ROUTE_CIPHER_SECRET =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_ROUTE_SECRET) ||
  'EA_STUDIO_ROUTE_KEY_v1_9f4b2c8e1a7d3056';

const IV_BYTES = 4;
const MAC_BYTES = 6;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(val: number, bits: number): number {
  return (val >>> bits) | (val << (32 - bits));
}

function sha256Bytes(input: Uint8Array): Uint8Array {
  const bitLen = input.length * 8;
  const paddedLen = Math.ceil((input.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(input);
  padded[input.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) {
    outView.setUint32(i * 4, H[i], false);
  }
  return out;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const merged = new Uint8Array(total);
  let pos = 0;
  for (const arr of arrays) {
    merged.set(arr, pos);
    pos += arr.length;
  }
  return merged;
}

function computeKeystream(scope: RouteTokenScope, iv: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  const header = textEncoder.encode(`${ROUTE_CIPHER_SECRET}|ctr|${scope}|`);
  let offset = 0;
  let counter = 0;
  while (offset < length) {
    const ctrBytes = textEncoder.encode(`|${counter}`);
    const block = sha256Bytes(concatBytes(header, iv, ctrBytes));
    const take = Math.min(block.length, length - offset);
    out.set(block.subarray(0, take), offset);
    offset += take;
    counter++;
  }
  return out;
}

function computeMacTag(scope: RouteTokenScope, iv: Uint8Array, cipherBytes: Uint8Array): Uint8Array {
  const macPrefix = textEncoder.encode(`${ROUTE_CIPHER_SECRET}|mac|${scope}|`);
  return sha256Bytes(concatBytes(macPrefix, iv, cipherBytes)).subarray(0, MAC_BYTES);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array | null {
  if (!str || !/^[A-Za-z0-9_-]+$/.test(str)) return null;
  try {
    const padLen = (4 - (str.length % 4)) % 4;
    const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function encryptRouteId(rawId: string, scope: RouteTokenScope): string {
  const cleanId = String(rawId || '').trim();
  if (!cleanId) return '';
  const plainBytes = textEncoder.encode(cleanId);
  const iv = sha256Bytes(textEncoder.encode(`${ROUTE_CIPHER_SECRET}|iv|${scope}|${cleanId}`)).subarray(0, IV_BYTES);
  const stream = computeKeystream(scope, iv, plainBytes.length);
  const cipherBytes = new Uint8Array(plainBytes.length);
  for (let i = 0; i < plainBytes.length; i++) {
    cipherBytes[i] = plainBytes[i] ^ stream[i];
  }
  const mac = computeMacTag(scope, iv, cipherBytes);
  return `${SCOPE_PREFIX[scope]}${toBase64Url(concatBytes(iv, cipherBytes, mac))}`;
}

export function decryptRouteToken(token: string | undefined, scope: RouteTokenScope): string | null {
  if (!token) return null;
  const trimmed = String(token).trim();
  const prefix = SCOPE_PREFIX[scope];
  if (!trimmed.startsWith(prefix)) return null;

  const payload = fromBase64Url(trimmed.slice(prefix.length));
  if (!payload || payload.length <= IV_BYTES + MAC_BYTES) return null;

  const iv = payload.subarray(0, IV_BYTES);
  const cipherBytes = payload.subarray(IV_BYTES, payload.length - MAC_BYTES);
  const mac = payload.subarray(payload.length - MAC_BYTES);
  const expectedMac = computeMacTag(scope, iv, cipherBytes);

  let diff = 0;
  for (let i = 0; i < MAC_BYTES; i++) {
    diff |= mac[i] ^ expectedMac[i];
  }
  if (diff !== 0) return null;

  const stream = computeKeystream(scope, iv, cipherBytes.length);
  const plainBytes = new Uint8Array(cipherBytes.length);
  for (let i = 0; i < cipherBytes.length; i++) {
    plainBytes[i] = cipherBytes[i] ^ stream[i];
  }

  try {
    const decoded = textDecoder.decode(plainBytes);
    return decoded || null;
  } catch {
    return null;
  }
}

export function encryptWorkflowId(id: string): string {
  return encryptRouteId(id, 'workflow');
}

export function decryptWorkflowId(token: string | undefined): string | null {
  return decryptRouteToken(token, 'workflow');
}

export function encryptWorkflowGroupId(id: string): string {
  return encryptRouteId(id, 'workflow-group');
}

export function decryptWorkflowGroupId(token: string | undefined): string | null {
  return decryptRouteToken(token, 'workflow-group');
}

export function buildWorkflowCanvasRoute(workflowId: string, groupId?: string): string {
  const wfTok = encryptWorkflowId(workflowId);
  if (!wfTok) return '/create-workflow';
  const grpTok = groupId ? encryptWorkflowGroupId(groupId) : '';
  if (grpTok) {
    return `/create-workflow/group/${grpTok}/${wfTok}`;
  }
  return `/create-workflow/${wfTok}`;
}

export function buildWorkflowGroupRoute(groupId: string, activeWorkflowId?: string): string {
  const grpTok = encryptWorkflowGroupId(groupId);
  if (!grpTok) return '/create-workflow';
  if (activeWorkflowId) {
    const wfTok = encryptWorkflowId(activeWorkflowId);
    if (wfTok) return `/create-workflow/group/${grpTok}/${wfTok}`;
  }
  return `/create-workflow/group/${grpTok}`;
}
