import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentMethod } from '@prisma/client';
import { PaymentGatewayPort } from './payment-gateway.port';
import {
  computeHmacSha256Hex,
  PaymentGatewayService,
  timingSafeEqualStrings,
} from './payment-gateway.service';

describe('PaymentGatewayService', () => {
  const mockConfig = (provider = '') =>
    ({
      get: jest.fn((key: string) => (key === 'paymentGateway.provider' ? provider : undefined)),
    }) as unknown as ConfigService;

  it('reports unconfigured status and throws 503 for every gateway operation when no adapter is bound', async () => {
    const svc = new PaymentGatewayService(mockConfig(''));

    expect(svc.isConfigured()).toBe(false);
    expect(svc.getStatus()).toEqual({ configured: false, provider: null });
    expect(svc.supportsOrderLookup()).toBe(false);
    expect(svc.supportsCreateOrderIdempotency()).toBe(false);
    expect(svc.supportsRefundIdempotency()).toBe(false);

    expect(() => svc.getProviderName()).toThrow(ServiceUnavailableException);
    await expect(
      svc.createOrder({
        attemptId: 'att-1',
        bookingGroupId: 'grp-1',
        groupReference: 'GRP-1',
        propertyId: 'prop-1',
        amount: '300.00',
        currency: 'USD',
        method: PaymentMethod.CARD,
        idempotencyKey: 'idem-1',
      }),
    ).rejects.toThrow(ServiceUnavailableException);

    await expect(svc.lookupOrderByIdempotencyKey('idem-1')).rejects.toThrow(
      ServiceUnavailableException,
    );

    expect(() =>
      svc.verifyWebhookSignatureAndParse('test', {}, Buffer.from('{}')),
    ).toThrow(ServiceUnavailableException);

    await expect(
      svc.refundPayment({
        refundId: 'rfd-1',
        providerPaymentId: 'pay-1',
        amount: '100.00',
        currency: 'USD',
        reason: 'Cancelled',
        idempotencyKey: 'rfd-idem-1',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('requires non-empty rawBody before delegating webhook verification to a configured adapter', () => {
    const adapter: PaymentGatewayPort = {
      isConfigured: () => true,
      getProviderName: () => 'stub',
      supportsOrderLookup: () => true,
      supportsCreateOrderIdempotency: () => true,
      supportsRefundIdempotency: () => true,
      createOrder: jest.fn(),
      lookupOrderByIdempotencyKey: jest.fn(),
      verifyWebhookSignatureAndParse: jest.fn().mockReturnValue({
        kind: 'PAYMENT',
        provider: 'stub',
        providerEventId: 'evt-1',
        providerOrderId: 'ord-1',
        providerPaymentId: 'pay-1',
        status: 'CAPTURED',
        capturedAmount: '300.00',
        capturedCurrency: 'USD',
      }),
      refundPayment: jest.fn(),
    };

    const svc = new PaymentGatewayService(mockConfig('stub'), adapter);
    expect(() => svc.verifyWebhookSignatureAndParse('stub', {}, undefined)).toThrow(
      UnauthorizedException,
    );
    expect(() => svc.verifyWebhookSignatureAndParse('stub', {}, Buffer.alloc(0))).toThrow(
      UnauthorizedException,
    );

    const parsed = svc.verifyWebhookSignatureAndParse(
      'stub',
      { 'x-signature': 'sig' },
      Buffer.from('{"ok":true}'),
    );
    expect(parsed.kind).toBe('PAYMENT');
    expect(adapter.verifyWebhookSignatureAndParse).toHaveBeenCalledTimes(1);
  });

  it('compares signatures using constant-time equality and rejects length mismatches or empties', () => {
    const body = Buffer.from('{"event":"payment.captured"}');
    const hex = computeHmacSha256Hex('secret-key-123', body);

    expect(timingSafeEqualStrings(hex, hex)).toBe(true);
    expect(timingSafeEqualStrings(hex, '0'.repeat(hex.length))).toBe(false);
    expect(timingSafeEqualStrings(hex, hex.slice(0, -2))).toBe(false);
    expect(timingSafeEqualStrings('', '')).toBe(false);
  });
});
