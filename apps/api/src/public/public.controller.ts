import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { PublicService } from './public.service';

@Public()
@Controller('public')
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

  @Get('hotel')
  async getHotel(
    @Query('propertyId', new ParseUUIDPipe({ optional: true })) propertyId?: string,
    @Query('propertyCode') propertyCode?: string,
  ) {
    return this.publicService.getHotelOverview(propertyId, propertyCode);
  }

  @Get('rooms')
  async listRooms(
    @Query('propertyId', new ParseUUIDPipe({ optional: true })) propertyId?: string,
    @Query('propertyCode') propertyCode?: string,
    @Query('search') search?: string,
    @Query('guests') guests?: string,
  ) {
    const parsedGuests =
      guests !== undefined && guests.trim() !== '' ? Number(guests) : undefined;
    return this.publicService.listPublicRooms({
      propertyId,
      propertyCode,
      search,
      guests: parsedGuests,
    });
  }

  @Get('rooms/:roomTypeId')
  async getRoomDetail(
    @Param('roomTypeId', ParseUUIDPipe) roomTypeId: string,
    @Query('propertyId', new ParseUUIDPipe({ optional: true })) propertyId?: string,
  ) {
    return this.publicService.getPublicRoomDetail(roomTypeId, propertyId);
  }
}
