import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions(PERMISSION_CODES.USER_VIEW)
  async list(
    @CurrentUser() user: JwtUserPayload,
    @Query('search') search?: string,
    @Query('roleCode') roleCode?: string,
  ) {
    return this.usersService.listUsers(user.organizationId, { search, roleCode });
  }

  @Get(':id')
  @RequirePermissions(PERMISSION_CODES.USER_VIEW)
  async get(@CurrentUser() user: JwtUserPayload, @Param('id') id: string) {
    return this.usersService.getUser(user.organizationId, id);
  }

  @Post()
  @RequirePermissions(PERMISSION_CODES.USER_MANAGE)
  async create(@CurrentUser() user: JwtUserPayload, @Body() dto: CreateUserDto) {
    return this.usersService.createUser(user.organizationId, user.sub, dto);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSION_CODES.USER_MANAGE)
  async update(
    @CurrentUser() user: JwtUserPayload,
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.usersService.updateUser(user.organizationId, id, user.sub, dto);
  }

  @Post(':id/deactivate')
  @RequirePermissions(PERMISSION_CODES.USER_MANAGE)
  async deactivate(@CurrentUser() user: JwtUserPayload, @Param('id') id: string) {
    return this.usersService.deactivateUser(user.organizationId, id, user.sub);
  }
}
