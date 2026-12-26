export interface RequestIdState<T> { requestId: string | null; fingerprint: string | null; pending: boolean; payload: T | null }
export interface SubmissionLock { current: boolean }

export function acquireSubmissionLock(lock: SubmissionLock): boolean {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>).sort().reduce<Record<string, unknown>>((result, key) => {
      result[key] = canonicalize((value as Record<string, unknown>)[key]);
      return result;
    }, {});
  }
  return value;
}

export function fingerprint(payload: unknown): string {
  if (payload && typeof payload === 'object' && !Array.isArray(payload) && 'requestId' in payload) {
    const businessPayload = { ...(payload as Record<string, unknown>) };
    delete businessPayload.requestId;
    return JSON.stringify(canonicalize(businessPayload));
  }
  return JSON.stringify(canonicalize(payload));
}

function createRequestId(): string {
  const bytes = new Uint8Array(16);
  const webCrypto = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto : undefined;
  if (webCrypto?.getRandomValues) webCrypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function beginRequest<T>(state: RequestIdState<T>, payload: T): RequestIdState<T> {
  const nextFingerprint = fingerprint(payload);
  if (state.requestId && state.fingerprint === nextFingerprint) return { ...state, pending: true };
  const requestId = typeof globalThis.crypto !== 'undefined' && globalThis.crypto.randomUUID
    ? globalThis.crypto.randomUUID()
    : createRequestId();
  return { requestId, fingerprint: nextFingerprint, pending: true, payload };
}

export function finishRequest<T>(state: RequestIdState<T>, success: boolean): RequestIdState<T> {
  return success ? { requestId: null, fingerprint: null, pending: false, payload: null } : { ...state, pending: false };
}

export function canSubmit<T>(state: RequestIdState<T>): boolean { return !state.pending; }
