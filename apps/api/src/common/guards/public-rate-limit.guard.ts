import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const PUBLIC_RATE_LIMIT_KEY = 'publicRateLimitOptions';

export interface PublicRateLimitOptions {
  maxRequests: number;
  windowMs: number;
}

export const PublicRateLimit = (maxRequests: number, windowMs: number) =>
  SetMetadata(PUBLIC_RATE_LIMIT_KEY, { maxRequests, windowMs } satisfies PublicRateLimitOptions);

@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TESTS !== 'true') {
      return true;
    }

    const opts = this.reflector.getAllAndOverride<PublicRateLimitOptions>(
      PUBLIC_RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    ) || { maxRequests: 30, windowMs: 60_000 };

    const req = context.switchToHttp().getRequest();
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const routeKey = `${req.method}:${req.route?.path || req.path}:${ip}`;

    const now = Date.now();
    const cutoff = now - opts.windowMs;
    const timestamps = (this.buckets.get(routeKey) || []).filter((ts) => ts > cutoff);

    if (timestamps.length >= opts.maxRequests) {
      throw new HttpException(
        'Too many requests. Please wait briefly before trying again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    timestamps.push(now);
    this.buckets.set(routeKey, timestamps);

    // Keep memory bounded across long uptime
    if (this.buckets.size > 5000) {
      for (const [key, list] of this.buckets.entries()) {
        if (list.length === 0 || list[list.length - 1] <= cutoff) {
          this.buckets.delete(key);
        }
      }
    }

    return true;
  }
}
