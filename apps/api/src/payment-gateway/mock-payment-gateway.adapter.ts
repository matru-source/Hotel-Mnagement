import { Injectable } from '@nestjs/common';
import {
  CreateGatewayOrderInput,
  CreateGatewayOrderOutcome,
  ExecuteGatewayRefundInput,
  ExecuteGatewayRefundOutcome,
  LookupGatewayOrderOutcome,
  PaymentGatewayPort,
  VerifiedWebhookEvent,
} from './payment-gateway.port';

@Injectable()
export class MockPaymentGatewayAdapter implements PaymentGatewayPort {
  getProviderName(): string {
    return 'mock-demo-gateway';
  }

  isConfigured(): boolean {
    return true;
  }

  supportsOrderLookup(): boolean {
    return true;
  }

  supportsCreateOrderIdempotency(): boolean {
    return true;
  }

  supportsRefundIdempotency(): boolean {
    return true;
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderOutcome> {
    return {
      outcome: 'CREATED',
      provider: 'mock-demo-gateway',
      providerOrderId: `MOCK-ORD-${input.groupReference}-${Date.now().toString().slice(-5)}`,
      checkoutPayload: {
        mock: true,
        amount: input.amount,
        currency: input.currency,
      },
    };
  }

  async lookupOrderByIdempotencyKey(idempotencyKey: string): Promise<LookupGatewayOrderOutcome> {
    return {
      found: false,
      confirmedAbsent: true,
      reason: `Mock lookup for ${idempotencyKey}`,
    };
  }

  verifyWebhookSignatureAndParse(
    providerParam: string,
    _headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer | undefined,
  ): VerifiedWebhookEvent {
    const parsed = rawBody ? JSON.parse(rawBody.toString('utf8')) : {};
    return {
      kind: 'PAYMENT',
      provider: providerParam || 'mock-demo-gateway',
      providerEventId: parsed.eventId || `mock-evt-${Date.now()}`,
      providerOrderId: parsed.providerOrderId || null,
      providerPaymentId: parsed.providerPaymentId || `MOCK-PAY-${Date.now()}`,
      status: 'CAPTURED',
      capturedAmount: parsed.amount || '0.00',
      capturedCurrency: parsed.currency || 'INR',
    };
  }

  async refundPayment(input: ExecuteGatewayRefundInput): Promise<ExecuteGatewayRefundOutcome> {
    return {
      outcome: 'CONFIRMED',
      refundProviderId: `MOCK-REF-${Date.now().toString().slice(-6)}`,
      confirmedAmount: input.amount,
      confirmedCurrency: input.currency,
    };
  }
}
