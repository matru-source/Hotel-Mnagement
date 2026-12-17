import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CreateGuestDto, UpdateGuestDto } from './dto/guest.dto';
import { GuestsService } from './guests.service';

@Controller('guests')
export class GuestsController {
  constructor(private readonly guestsService: GuestsService) {}

  @Get()
  @RequirePermissions(PERMISSION_CODES.GUEST_MANAGE)
  async list(
    @CurrentUser() user: JwtUserPayload,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.guestsService.listGuests(user.organizationId, {
      search,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 25,
    });
  }

  @Get(':id')
  @RequirePermissions(PERMISSION_CODES.GUEST_MANAGE)
  async get(@CurrentUser() user: JwtUserPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.guestsService.getGuest(user.organizationId, id);
  }

  @Post()
  @RequirePermissions(PERMISSION_CODES.GUEST_MANAGE)
  async create(@CurrentUser() user: JwtUserPayload, @Body() dto: CreateGuestDto) {
    return this.guestsService.createGuest(user.organizationId, user.sub, dto);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSION_CODES.GUEST_MANAGE)
  async update(
    @CurrentUser() user: JwtUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGuestDto,
  ) {
    return this.guestsService.updateGuest(user.organizationId, id, user.sub, dto);
  }
}
