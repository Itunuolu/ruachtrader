import { NotFoundException, ForbiddenException } from '@nestjs/common';

export function assertOwnership(
  resourceUserId: string | null | undefined,
  callerUserId: string,
): void {
  if (!resourceUserId) {
    throw new NotFoundException();
  }
  if (resourceUserId !== callerUserId) {
    throw new ForbiddenException();
  }
}
