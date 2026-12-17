import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { RequirePropertyAccess } from '../common/decorators/property-access.decorator';
import { PrintingService } from './printing.service';

@Controller('properties/:propertyId/print')
@RequirePropertyAccess('propertyId')
export class PrintingController {
  constructor(private readonly printingService: PrintingService) {}

  @Get('registration/:bookingId')
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async getRegistrationCard(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ) {
    return this.printingService.getRegistrationCard(user.organizationId, propertyId, bookingId);
  }

  @Get('folio/:folioId')
  @RequirePermissions(PERMISSION_CODES.FOLIO_MANAGE)
  async getFolioStatement(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('folioId', ParseUUIDPipe) folioId: string,
  ) {
    return this.printingService.getFolioStatement(user.organizationId, propertyId, folioId);
  }

  @Get('receipt/:paymentId')
  @RequirePermissions(PERMISSION_CODES.PAYMENT_MANAGE)
  async getPaymentReceipt(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
  ) {
    return this.printingService.getPaymentReceipt(user.organizationId, propertyId, paymentId);
  }
}
