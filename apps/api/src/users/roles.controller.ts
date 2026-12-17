import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CreateRoleDto, UpdateRolePermissionsDto } from './dto/role.dto';
import { UsersService } from './users.service';

@Controller()
export class RolesController {
  constructor(private readonly usersService: UsersService) {}

  @Get('roles')
  @RequirePermissions(PERMISSION_CODES.ROLE_VIEW)
  async listRoles(@CurrentUser() user: JwtUserPayload) {
    return this.usersService.listRoles(user.organizationId);
  }

  @Get('permissions')
  @RequirePermissions(PERMISSION_CODES.ROLE_VIEW)
  async listPermissions() {
    return this.usersService.listPermissions();
  }

  @Post('roles')
  @RequirePermissions(PERMISSION_CODES.ROLE_MANAGE)
  async createRole(@CurrentUser() user: JwtUserPayload, @Body() dto: CreateRoleDto) {
    return this.usersService.createRole(user.organizationId, user.sub, dto);
  }

  @Patch('roles/:id/permissions')
  @RequirePermissions(PERMISSION_CODES.ROLE_MANAGE)
  async updateRolePermissions(
    @CurrentUser() user: JwtUserPayload,
    @Param('id') id: string,
    @Body() dto: UpdateRolePermissionsDto,
  ) {
    return this.usersService.updateRolePermissions(user.organizationId, id, user.sub, dto);
  }
}
