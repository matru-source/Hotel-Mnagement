import { BadRequestException } from '@nestjs/common';

const MS_PER_DAY = 86_400_000;
const DATE_STRING_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Converts a UTC instant into a YYYY-MM-DD calendar date in the property's IANA timezone.
 */
export function getPropertyLocalDate(instant: Date, timeZone: string): string {
  if (!(instant instanceof Date) || Number.isNaN(instant.getTime())) {
    throw new BadRequestException('Invalid timestamp provided for stay date calculation');
  }

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    throw new BadRequestException(`Invalid property timezone: "${timeZone}"`);
  }

  const parts = formatter.formatToParts(instant);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new BadRequestException('Unable to resolve property local calendar date');
  }

  return `${year}-${month}-${day}`;
}

function parseCalendarDateUtcMs(dateStr: string): number {
  if (!DATE_STRING_REGEX.test(dateStr)) {
    throw new BadRequestException(`Invalid calendar date "${dateStr}"; expected YYYY-MM-DD`);
  }
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    throw new BadRequestException(`Non-existent calendar date "${dateStr}"`);
  }
  return ms;
}

export interface StayNightBreakdown {
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  nightDates: string[];
}

/**
 * Computes billable hotel stay nights from two calendar dates (YYYY-MM-DD).
 * Example: checkInDate = "2026-12-10", checkOutDate = "2026-12-12" -> 2 nights:
 * ["2026-12-10", "2026-12-11"].
 */
export function calculateStayNightsFromDates(
  checkInDate: string,
  checkOutDate: string,
): StayNightBreakdown {
  const startMs = parseCalendarDateUtcMs(checkInDate);
  const endMs = parseCalendarDateUtcMs(checkOutDate);

  const diffDays = Math.round((endMs - startMs) / MS_PER_DAY);
  if (diffDays < 1) {
    throw new BadRequestException(
      'Check-out date must be at least one calendar night after check-in date',
    );
  }

  const nightDates: string[] = [];
  for (let i = 0; i < diffDays; i += 1) {
    const d = new Date(startMs + i * MS_PER_DAY);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    nightDates.push(`${yyyy}-${mm}-${dd}`);
  }

  return {
    checkInDate,
    checkOutDate,
    nights: diffDays,
    nightDates,
  };
}

/**
 * Computes billable hotel stay nights from UTC instants evaluated in the property's timezone.
 * DST transitions never cause fractional day errors because calendar dates are normalized to UTC days.
 */
export function calculateStayNights(
  checkInInstant: Date,
  checkOutInstant: Date,
  propertyTimezone: string,
): StayNightBreakdown {
  const checkInDate = getPropertyLocalDate(checkInInstant, propertyTimezone);
  const checkOutDate = getPropertyLocalDate(checkOutInstant, propertyTimezone);
  return calculateStayNightsFromDates(checkInDate, checkOutDate);
}

/**
 * Builds deterministic deduplication key for daily ROOM_NIGHT folio postings.
 */
export function buildRoomNightChargeReference(bookingId: string, stayDate: string): string {
  parseCalendarDateUtcMs(stayDate);
  return `${bookingId}:${stayDate}`;
}
