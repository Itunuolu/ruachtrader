import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

export interface CurrentUser {
  sub: string;
  role: string;
  sessionId: string;
  type: 'access';
}

export const CurrentUser = createParamDecorator(
  (data: keyof CurrentUser | undefined, context: ExecutionContext) => {
    const request = context.switchToHttp().getRequest();
    const user = request['user'] as CurrentUser | undefined;
    if (data && user) {
      return user[data];
    }
    return user;
  },
);
