import { acquireSubmissionLock, beginRequest, canSubmit, finishRequest, fingerprint, type RequestIdState } from './request-id';

type Payload = { requestId?: string; productId: string; warehouseId?: string; destinationWarehouseId?: string; quantity: number; reference: string; reason: string };
const initial: RequestIdState<Payload> = { requestId: null, fingerprint: null, pending: false, payload: null };

describe('movement request IDs', () => {
  it('reuses an ID for an unchanged retry', () => {
    const payload = { requestId: '', productId: 'p', quantity: 1, reference: 'ref', reason: 'r' };
    const first = beginRequest(initial, payload);
    const failed = finishRequest(first, false);
    expect(beginRequest(failed, { ...payload, requestId: first.requestId! }).requestId).toBe(first.requestId);
  });
  it('generates a new ID when a business field changes', () => {
    const first = beginRequest(initial, { productId: 'p', quantity: 1, reference: 'ref', reason: 'r' });
    const second = beginRequest(finishRequest(first, false), { productId: 'p', quantity: 2, reference: 'ref', reason: 'r' });
    expect(second.requestId).not.toBe(first.requestId);
  });
  it.each([
    ['productId', { productId: 'other' }], ['warehouseId', { warehouseId: 'w2' }],
    ['destinationWarehouseId', { destinationWarehouseId: 'w2' }], ['quantity', { quantity: 2 }],
    ['reference', { reference: 'other-ref' }], ['reason', { reason: 'other-reason' }],
  ])('changes the request ID when %s changes', (_field, change) => {
    const first = beginRequest(initial, { productId: 'p', warehouseId: 'w1', destinationWarehouseId: 'w3', quantity: 1, reference: 'ref', reason: 'r' });
    const second = beginRequest(finishRequest(first, false), { productId: 'p', warehouseId: 'w1', destinationWarehouseId: 'w3', quantity: 1, reference: 'ref', reason: 'r', ...change });
    expect(second.requestId).not.toBe(first.requestId);
  });
  it('fingerprints business fields deterministically regardless of key order', () => {
    expect(fingerprint({ requestId: 'one', quantity: 1, productId: 'p', reason: 'r' })).toBe(fingerprint({ reason: 'r', productId: 'p', quantity: 1, requestId: 'two' }));
  });
  it('allows only one synchronous submission lock holder', () => {
    const lock = { current: false };
    expect(acquireSubmissionLock(lock)).toBe(true);
    expect(acquireSubmissionLock(lock)).toBe(false);
    lock.current = false;
    expect(acquireSubmissionLock(lock)).toBe(true);
  });
  it('clears the ID after success and prevents pending double-submit', () => {
    const pending = beginRequest(initial, { productId: 'p', quantity: 1, reference: 'ref', reason: 'r' });
    expect(canSubmit(pending)).toBe(false);
    expect(finishRequest(pending, true).requestId).toBeNull();
  });
});
