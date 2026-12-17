import { Controller, Get, Query } from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { AuditService } from './audit.service';

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions(PERMISSION_CODES.AUDIT_VIEW)
  async list(
    @CurrentUser() user: JwtUserPayload,
    @Query('propertyId') propertyId?: string,
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.auditService.listLogs({
      organizationId: user.organizationId,
      propertyId,
      action,
      entityType,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 25,
    });
  }
}
