import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private readonly enabled: boolean;
  private readonly url: string;

  constructor(private readonly configService: ConfigService) {
    this.enabled = this.configService.get<boolean>('redis.enabled') ?? true;
    this.url = this.configService.get<string>('redis.url') || 'redis://localhost:6379';
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled) {
      this.logger.warn('Redis is disabled via REDIS_ENABLED=false');
      return;
    }

    this.client = new Redis(this.url, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      retryStrategy: (times) => {
        if (times > 3) {
          return null;
        }
        return Math.min(times * 200, 1000);
      },
    });

    this.client.on('error', (err) => {
      this.logger.warn(`Redis connection warning: ${err.message}`);
    });

    try {
      await this.client.connect();
      this.logger.log('Redis connection established');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Redis unavailable at startup (${message}); continuing with degraded cache`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  async ping(): Promise<'ok' | 'disabled' | 'unavailable'> {
    if (!this.enabled) {
      return 'disabled';
    }
    if (!this.client) {
      return 'unavailable';
    }
    try {
      const response = await this.client.ping();
      return response === 'PONG' ? 'ok' : 'unavailable';
    } catch {
      return 'unavailable';
    }
  }

  async setWithTtl(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (!this.client || this.client.status !== 'ready') return;
    await this.client.set(key, value, 'EX', ttlSeconds);
  }

  async get(key: string): Promise<string | null> {
    if (!this.client || this.client.status !== 'ready') return null;
    return this.client.get(key);
  }

  async del(key: string): Promise<void> {
    if (!this.client || this.client.status !== 'ready') return;
    await this.client.del(key);
  }
}
