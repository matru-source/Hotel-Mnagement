import { BadRequestException } from '@nestjs/common';
import {
  buildRoomNightChargeReference,
  calculateStayNights,
  calculateStayNightsFromDates,
  getPropertyLocalDate,
} from './room-night.util';

describe('room-night.util', () => {
  it('charges exactly 2 nights for December 10 check-in and December 12 checkout', () => {
    const result = calculateStayNightsFromDates('2026-12-10', '2026-12-12');
    expect(result.nights).toBe(2);
    expect(result.nightDates).toEqual(['2026-12-10', '2026-12-11']);
  });

  it('respects property timezone when UTC date differs from local check-in date', () => {
    // 2026-12-10 22:00:00-05:00 is 2026-12-11 03:00:00Z in UTC
    const checkIn = new Date('2026-12-11T03:00:00.000Z');
    // 2026-12-12 11:00:00-05:00 is 2026-12-12 16:00:00Z in UTC
    const checkOut = new Date('2026-12-12T16:00:00.000Z');

    const nyResult = calculateStayNights(checkIn, checkOut, 'America/New_York');
    expect(nyResult.checkInDate).toBe('2026-12-10');
    expect(nyResult.checkOutDate).toBe('2026-12-12');
    expect(nyResult.nights).toBe(2);
    expect(nyResult.nightDates).toEqual(['2026-12-10', '2026-12-11']);

    // In UTC, those exact instants fall on Dec 11 and Dec 12 (1 night)
    const utcResult = calculateStayNights(checkIn, checkOut, 'UTC');
    expect(utcResult.nights).toBe(1);
  });

  it('handles Asia/Colombo (+05:30) boundaries and DST transitions cleanly', () => {
    // 2026-12-10 23:30:00+05:30 = 2026-12-10 18:00:00Z
    const colomboCheckIn = new Date('2026-12-10T18:00:00.000Z');
    // 2026-12-12 00:30:00+05:30 = 2026-12-11 19:00:00Z
    const colomboCheckOut = new Date('2026-12-11T19:00:00.000Z');
    expect(getPropertyLocalDate(colomboCheckIn, 'Asia/Colombo')).toBe('2026-12-10');
    expect(getPropertyLocalDate(colomboCheckOut, 'Asia/Colombo')).toBe('2026-12-12');
    expect(calculateStayNights(colomboCheckIn, colomboCheckOut, 'Asia/Colombo').nights).toBe(2);

    // DST fall-back weekend in New York (2026-10-31 to 2026-11-02 = 2 nights)
    const dstStart = new Date('2026-10-31T18:00:00.000Z');
    const dstEnd = new Date('2026-11-02T16:00:00.000Z');
    expect(calculateStayNights(dstStart, dstEnd, 'America/New_York').nights).toBe(2);
  });

  it('rejects same-day or inverted stay dates', () => {
    expect(() => calculateStayNightsFromDates('2026-12-10', '2026-12-10')).toThrow(
      BadRequestException,
    );
    expect(() => calculateStayNightsFromDates('2026-12-12', '2026-12-10')).toThrow(
      BadRequestException,
    );
  });

  it('builds deterministic room-night charge reference keys', () => {
    expect(buildRoomNightChargeReference('booking-123', '2026-12-10')).toBe(
      'booking-123:2026-12-10',
    );
  });
});
