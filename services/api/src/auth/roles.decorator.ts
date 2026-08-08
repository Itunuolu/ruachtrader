import { SetMetadata } from '@nestjs/common';
import type { UserRole } from '@ruach/database' with { 'resolution-mode': 'import' };

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
