import { Controller, Get } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get()
  async check() {
    let database: 'ok' | 'unavailable' = 'unavailable';
    try {
      await this.prisma.ping();
      database = 'ok';
    } catch {
      database = 'unavailable';
    }

    const redisStatus = await this.redis.ping();

    return {
      status: database === 'ok' ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      services: {
        database,
        redis: redisStatus,
      },
    };
  }
}
