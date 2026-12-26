import { canMutate, canOpenMovementRoute } from './access';

describe('movement route access', () => {
  it.each(['STAFF', 'MANAGER'] as const)('%s can access movement forms', (role) => {
    expect(canMutate(role)).toBe(true);
    expect(canOpenMovementRoute(role)).toBe(true);
  });
  it('VIEWER cannot access movement forms', () => {
    expect(canMutate('VIEWER')).toBe(false);
    expect(canOpenMovementRoute('VIEWER')).toBe(false);
  });
});
