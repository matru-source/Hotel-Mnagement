import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { JwtUserPayload } from '@hrms/shared';

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): JwtUserPayload => {
    const request = ctx.switchToHttp().getRequest();
    return request.user as JwtUserPayload;
  },
);
