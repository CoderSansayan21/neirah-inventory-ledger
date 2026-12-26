import type { Role } from './types';

export const mutationRoles: Role[] = ['STAFF', 'MANAGER'];
export function canMutate(role: Role | undefined): boolean { return role === 'STAFF' || role === 'MANAGER'; }
export function canOpenMovementRoute(role: Role | undefined): boolean { return canMutate(role); }
export function canManageAdjustments(role: Role | undefined): boolean { return role === 'MANAGER'; }
