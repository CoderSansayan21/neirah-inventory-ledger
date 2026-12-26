import { canManageAdjustments, canMutate, canOpenMovementRoute } from './access';

describe('movement route access', () => {
  it.each(['STAFF', 'MANAGER'] as const)('%s can access movement forms', (role) => {
    expect(canMutate(role)).toBe(true);
    expect(canOpenMovementRoute(role)).toBe(true);
  });
  it('VIEWER cannot access movement forms', () => {
    expect(canMutate('VIEWER')).toBe(false);
    expect(canOpenMovementRoute('VIEWER')).toBe(false);
  });
  it.each(['STAFF', 'VIEWER'] as const)('%s cannot see adjustment or reverse controls', (role) => {
    expect(canManageAdjustments(role)).toBe(false);
  });
  it('MANAGER can see adjustment and reverse controls', () => {
    expect(canManageAdjustments('MANAGER')).toBe(true);
  });
});
