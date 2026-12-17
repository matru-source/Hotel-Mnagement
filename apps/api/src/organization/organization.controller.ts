import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES, SYSTEM_ROLE_CODES } from '@hrms/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CreatePropertyDto } from './dto/create-property.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';
import { OrganizationService } from './organization.service';

@Controller()
export class OrganizationController {
  constructor(private readonly organizationService: OrganizationService) {}

  @Get('organization')
  async getOrganization(@CurrentUser() user: JwtUserPayload) {
    return this.organizationService.getOrganization(user.organizationId);
  }

  @Patch('organization')
  @RequirePermissions(PERMISSION_CODES.ORGANIZATION_MANAGE)
  async updateOrganization(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: UpdateOrganizationDto,
  ) {
    return this.organizationService.updateOrganization(user.organizationId, user.sub, dto);
  }

  @Get('properties')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  async listProperties(@CurrentUser() user: JwtUserPayload) {
    const isOrgAdmin =
      Boolean(user.hasOrgWideAccess) &&
      (user.roles.includes(SYSTEM_ROLE_CODES.SUPER_ADMIN) ||
        user.roles.includes(SYSTEM_ROLE_CODES.MASTER_MANAGER));
    return this.organizationService.listProperties(
      user.organizationId,
      isOrgAdmin ? undefined : user.propertyIds,
    );
  }

  @Post('properties')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_MANAGE)
  async createProperty(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: CreatePropertyDto,
  ) {
    return this.organizationService.createProperty(user.organizationId, user.sub, dto);
  }

  @Patch('properties/:id')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_MANAGE)
  async updateProperty(
    @CurrentUser() user: JwtUserPayload,
    @Param('id') id: string,
    @Body() dto: UpdatePropertyDto,
  ) {
    return this.organizationService.updateProperty(user.organizationId, id, user.sub, dto);
  }
}
