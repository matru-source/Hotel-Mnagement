import { PaymentMethod } from '@prisma/client';

export const PAYMENT_GATEWAY_PORT = 'PAYMENT_GATEWAY_PORT';

export interface CreateGatewayOrderInput {
  attemptId: string;
  bookingGroupId: string;
  groupReference: string;
  propertyId: string;
  amount: string;
  currency: string;
  method: PaymentMethod;
  idempotencyKey: string;
}

export type CreateGatewayOrderOutcome =
  | {
      outcome: 'CREATED';
      provider: string;
      providerOrderId: string;
      checkoutPayload?: Record<string, unknown>;
    }
  | {
      outcome: 'REJECTED';
      provider: string;
      reason: string;
    }
  | {
      outcome: 'UNCERTAIN';
      provider: string;
      reason: string;
    };

export type LookupGatewayOrderOutcome =
  | {
      found: true;
      providerOrderId: string;
      status: 'CREATED' | 'PAID' | 'FAILED';
      providerPaymentId?: string;
      capturedAmount?: string;
      capturedCurrency?: string;
    }
  | {
      found: false;
      confirmedAbsent: boolean;
      reason?: string;
    };

export type VerifiedWebhookEvent =
  | {
      kind: 'PAYMENT';
      provider: string;
      providerEventId: string;
      providerOrderId: string | null;
      providerPaymentId: string;
      attemptId?: string;
      idempotencyKey?: string;
      status: 'CAPTURED' | 'FAILED';
      capturedAmount: string;
      capturedCurrency: string;
      failureReason?: string;
    }
  | {
      kind: 'REFUND';
      provider: string;
      providerEventId: string;
      providerPaymentId: string;
      refundProviderId: string;
      refundIdempotencyKey?: string;
      status: 'CONFIRMED' | 'FAILED';
      refundedAmount: string;
      refundedCurrency: string;
      failureReason?: string;
    };

export interface ExecuteGatewayRefundInput {
  refundId: string;
  providerPaymentId: string;
  amount: string;
  currency: string;
  reason: string;
  idempotencyKey: string;
}

export type ExecuteGatewayRefundOutcome =
  | {
      outcome: 'CONFIRMED';
      refundProviderId: string;
      confirmedAmount: string;
      confirmedCurrency: string;
    }
  | {
      outcome: 'PENDING_WEBHOOK';
      refundProviderId: string;
    }
  | {
      outcome: 'FAILED';
      reason: string;
    }
  | {
      outcome: 'UNCERTAIN';
      reason: string;
    };

export interface PaymentGatewayPort {
  getProviderName(): string | null;
  isConfigured(): boolean;
  supportsOrderLookup(): boolean;
  supportsCreateOrderIdempotency(): boolean;
  supportsRefundIdempotency(): boolean;
  createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderOutcome>;
  lookupOrderByIdempotencyKey(idempotencyKey: string): Promise<LookupGatewayOrderOutcome>;
  verifyWebhookSignatureAndParse(
    providerParam: string,
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer | undefined,
  ): VerifiedWebhookEvent;
  refundPayment(input: ExecuteGatewayRefundInput): Promise<ExecuteGatewayRefundOutcome>;
}
