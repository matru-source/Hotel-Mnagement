import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { FolioStatus } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { RequirePropertyAccess } from '../common/decorators/property-access.decorator';
import { BillingService } from './billing.service';
import {
  CreateRefundDto,
  PostFolioChargeDto,
  RecordPaymentDto,
  VoidReasonDto,
} from './dto/billing.dto';

@Controller('properties/:propertyId')
@RequirePropertyAccess('propertyId')
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get('folios')
  @RequirePermissions(PERMISSION_CODES.FOLIO_MANAGE)
  async listFolios(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query('status') status?: FolioStatus,
    @Query('search') search?: string,
  ) {
    return this.billingService.listFolios(user.organizationId, propertyId, {
      status,
      search,
    });
  }

  @Get('folios/:folioId')
  @RequirePermissions(PERMISSION_CODES.FOLIO_MANAGE)
  async getFolio(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('folioId', ParseUUIDPipe) folioId: string,
  ) {
    return this.billingService.getFolioDetail(user.organizationId, propertyId, folioId);
  }

  @Post('folios/:folioId/charges')
  @RequirePermissions(PERMISSION_CODES.FOLIO_MANAGE)
  async postCharge(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('folioId', ParseUUIDPipe) folioId: string,
    @Body() dto: PostFolioChargeDto,
  ) {
    return this.billingService.postCharge(
      user.organizationId,
      propertyId,
      folioId,
      user.sub,
      dto,
    );
  }

  @Post('folios/:folioId/charges/:itemId/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSION_CODES.FOLIO_MANAGE)
  async voidChargeItem(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('folioId', ParseUUIDPipe) folioId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: VoidReasonDto,
  ) {
    return this.billingService.voidChargeItem(
      user.organizationId,
      propertyId,
      folioId,
      itemId,
      user.sub,
      dto,
    );
  }

  @Post('folios/:folioId/payments')
  @RequirePermissions(PERMISSION_CODES.PAYMENT_MANAGE)
  async recordPayment(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('folioId', ParseUUIDPipe) folioId: string,
    @Body() dto: RecordPaymentDto,
  ) {
    return this.billingService.recordPayment(
      user.organizationId,
      propertyId,
      folioId,
      user.sub,
      dto,
    );
  }

  @Post('payments/:paymentId/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSION_CODES.PAYMENT_MANAGE)
  async voidPayment(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() dto: VoidReasonDto,
  ) {
    return this.billingService.voidPayment(
      user.organizationId,
      propertyId,
      paymentId,
      user.sub,
      dto,
    );
  }

  @Post('payments/:paymentId/refund')
  @RequirePermissions(PERMISSION_CODES.PAYMENT_MANAGE)
  async refundPayment(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() dto: CreateRefundDto,
  ) {
    return this.billingService.refundPayment(
      user.organizationId,
      propertyId,
      paymentId,
      user.sub,
      dto,
    );
  }
}
