import { Global, Module } from '@nestjs/common';
import { MockPaymentGatewayAdapter } from './mock-payment-gateway.adapter';
import { PAYMENT_GATEWAY_PORT } from './payment-gateway.port';
import { PaymentGatewayService } from './payment-gateway.service';

@Global()
@Module({
  providers: [
    MockPaymentGatewayAdapter,
    {
      provide: PAYMENT_GATEWAY_PORT,
      useExisting: MockPaymentGatewayAdapter,
    },
    PaymentGatewayService,
  ],
  exports: [PaymentGatewayService],
})
export class PaymentGatewayModule {}
