import {
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import {
  CreateGatewayOrderInput,
  CreateGatewayOrderOutcome,
  ExecuteGatewayRefundInput,
  ExecuteGatewayRefundOutcome,
  LookupGatewayOrderOutcome,
  PAYMENT_GATEWAY_PORT,
  PaymentGatewayPort,
  VerifiedWebhookEvent,
} from './payment-gateway.port';

export function timingSafeEqualStrings(expected: string, received: string): boolean {
  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(received, 'utf8');
  if (expectedBuf.length !== receivedBuf.length || expectedBuf.length === 0) {
    return false;
  }
  return timingSafeEqual(expectedBuf, receivedBuf);
}

export function computeHmacSha256Hex(secret: string, rawBody: Buffer): string {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

@Injectable()
export class PaymentGatewayService {
  constructor(
    private readonly configService: ConfigService,
    @Optional()
    @Inject(PAYMENT_GATEWAY_PORT)
    private readonly adapter?: PaymentGatewayPort,
  ) {}

  getStatus() {
    if (this.adapter) {
      return {
        configured: this.adapter.isConfigured(),
        provider: this.adapter.getProviderName(),
      };
    }

    const provider = this.configService.get<string>('paymentGateway.provider') || null;
    return {
      configured: false,
      provider,
    };
  }

  isConfigured(): boolean {
    return this.adapter ? this.adapter.isConfigured() : false;
  }

  getProviderName(): string {
    if (!this.adapter || !this.adapter.isConfigured()) {
      throw new ServiceUnavailableException('Online payment gateway is not configured');
    }
    return this.adapter.getProviderName() || 'configured-gateway';
  }

  supportsOrderLookup(): boolean {
    return this.adapter ? this.adapter.supportsOrderLookup() : false;
  }

  supportsCreateOrderIdempotency(): boolean {
    return this.adapter ? this.adapter.supportsCreateOrderIdempotency() : false;
  }

  supportsRefundIdempotency(): boolean {
    return this.adapter ? this.adapter.supportsRefundIdempotency() : false;
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderOutcome> {
    const adapter = this.requireConfiguredAdapter();
    return adapter.createOrder(input);
  }

  async lookupOrderByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<LookupGatewayOrderOutcome> {
    const adapter = this.requireConfiguredAdapter();
    return adapter.lookupOrderByIdempotencyKey(idempotencyKey);
  }

  verifyWebhookSignatureAndParse(
    providerParam: string,
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer | undefined,
  ): VerifiedWebhookEvent {
    const adapter = this.requireConfiguredAdapter();
    if (!rawBody || rawBody.length === 0) {
      throw new UnauthorizedException('Raw webhook payload is required for signature verification');
    }
    return adapter.verifyWebhookSignatureAndParse(providerParam, headers, rawBody);
  }

  async refundPayment(
    input: ExecuteGatewayRefundInput,
  ): Promise<ExecuteGatewayRefundOutcome> {
    const adapter = this.requireConfiguredAdapter();
    return adapter.refundPayment(input);
  }

  private requireConfiguredAdapter(): PaymentGatewayPort {
    if (!this.adapter || !this.adapter.isConfigured()) {
      throw new ServiceUnavailableException('Online payment gateway is not configured');
    }
    return this.adapter;
  }
}
