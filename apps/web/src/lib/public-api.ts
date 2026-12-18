export interface PublicOrganization {
  name: string;
  slug: string;
}

export interface PublicProperty {
  id: string;
  name: string;
  code: string;
  type: 'HOTEL' | 'RESTAURANT' | 'HOTEL_AND_RESTAURANT' | string;
  currency: string;
  timezone: string;
  address: string | null;
  phone: string | null;
  email: string | null;
}

export interface PublicRoomType {
  id: string;
  code: string;
  name: string;
  description: string | null;
  baseRate: string;
  maxOccupancy: number;
  activeRoomCount: number;
  vacantRoomCount: number;
}

export interface PublicHotelResponse {
  organization: PublicOrganization;
  properties: PublicProperty[];
  property: PublicProperty;
  roomTypes: PublicRoomType[];
}

export interface PublicRoomDetailResponse {
  organization: PublicOrganization;
  property: PublicProperty;
  roomType: PublicRoomType;
}

export interface PublicPaymentGatewayStatus {
  configured: boolean;
  provider: string | null;
  onlineHoldBookingsAllowed: boolean;
  mode: 'GATEWAY_CONFIGURED' | 'LOCAL_DEV_UNPAID_HOLDS' | 'UNAVAILABLE';
}

export interface PublicAvailabilityRoomType {
  id: string;
  code: string;
  name: string;
  description: string | null;
  nightlyRate: string;
  maxOccupancy: number;
  availableRoomsCount: number;
  requestedRooms: number;
  meetsCapacity: boolean;
  isAvailable: boolean;
  estimatedSubtotal: string;
  estimatedMealSubtotal?: string;
  selectedMeals?: Array<{
    code: string;
    name: string;
    pricePerPersonDay: string;
  }>;
  roomGstRate?: string;
  foodGstRate?: string;
  estimatedTaxes: string;
  estimatedTotal: string;
}

export interface PublicAvailabilityResponse {
  property: {
    id: string;
    name: string;
    code: string;
    currency: string;
    timezone: string;
  };
  search: {
    checkInDate: string;
    checkOutDate: string;
    nights: number;
    adults: number;
    children: number;
    rooms: number;
  };
  roomTypes: PublicAvailabilityRoomType[];
}

export interface OnlineBookingItem {
  id: string;
  bookingNumber: string;
  status: string;
  roomTypeCode: string;
  roomTypeName: string;
  assignedRoomNumber: string | null;
  adults: number;
  children: number;
  nightlyRate: string;
  paymentExpiresAt: string | null;
  specialRequests: string | null;
  cancellationReason: string | null;
}

export interface OnlinePaymentRefundSummary {
  id: string;
  amount: string;
  currency: string;
  status: string;
  refundProviderId: string | null;
  reason: string;
  failureReason: string | null;
  confirmedAt: string | null;
  createdAt: string;
}

export interface OnlinePaymentAttemptSummary {
  id: string;
  idempotencyKey?: string;
  provider: string;
  providerOrderId: string | null;
  method: string;
  amount: string;
  currency: string;
  capturedAmount: string | null;
  capturedCurrency: string | null;
  refundedAmount: string;
  status: string;
  verifiedAt: string | null;
  refundedAt: string | null;
  refunds?: OnlinePaymentRefundSummary[];
}

export interface OnlineBookingGroupSummary {
  id: string;
  groupReference: string;
  propertyName: string;
  propertyCode: string;
  roomCount: number;
  checkInDate: string | null;
  checkOutDate: string | null;
  nights: number;
  totalAmount: string;
  currency: string;
  createdAt: string;
  bookings: OnlineBookingItem[];
  paymentAttempts: OnlinePaymentAttemptSummary[];
}

export interface CreateOnlineBookingResponse {
  idempotentReplay: boolean;
  confirmationCode: string | null;
  bookingGroup: OnlineBookingGroupSummary;
}

export interface LookupOnlineBookingResponse {
  property: PublicProperty;
  bookingGroup: OnlineBookingGroupSummary;
}

export class PublicApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'PublicApiError';
  }
}

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

async function parseJsonOrThrow<T>(res: Response, fallbackMsg: string): Promise<T> {
  if (!res.ok) {
    let message = `${fallbackMsg} (${res.status})`;
    try {
      const payload = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(payload.message)) {
        message = payload.message.join(', ');
      } else if (payload.message) {
        message = payload.message;
      }
    } catch {
      // ignore non-JSON body
    }
    throw new PublicApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export function formatMoney(amount: string | number, currency: string): string {
  const num = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(num)) {
    return `${currency} ${amount}`;
  }
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${currency} ${num.toFixed(2)}`;
  }
}

export function getLocalDateOffsetIso(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return getLocalDateOffsetIso(days);
  const [y, m, d] = isoDate.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function calculateNightsBetween(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 0;
  const start = new Date(`${checkIn}T00:00:00Z`).getTime();
  const end = new Date(`${checkOut}T00:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.round((end - start) / (1000 * 60 * 60 * 24));
}

export async function fetchPublicHotel(propertyId?: string): Promise<PublicHotelResponse> {
  const params = new URLSearchParams();
  if (propertyId) params.set('propertyId', propertyId);
  const qs = params.toString();
  const res = await fetch(`${API_BASE_URL}/public/hotel${qs ? `?${qs}` : ''}`, {
    cache: 'no-store',
  });
  return parseJsonOrThrow<PublicHotelResponse>(res, 'Unable to load hotel details');
}

export async function fetchPublicRooms(options?: {
  propertyId?: string;
  search?: string;
  guests?: number;
}): Promise<PublicHotelResponse> {
  const params = new URLSearchParams();
  if (options?.propertyId) params.set('propertyId', options.propertyId);
  if (options?.search?.trim()) params.set('search', options.search.trim());
  if (options?.guests && options.guests > 0) params.set('guests', String(options.guests));
  const qs = params.toString();
  const res = await fetch(`${API_BASE_URL}/public/rooms${qs ? `?${qs}` : ''}`, {
    cache: 'no-store',
  });
  return parseJsonOrThrow<PublicHotelResponse>(res, 'Unable to load room catalog');
}

export async function fetchPublicRoomDetail(
  roomTypeId: string,
  propertyId?: string,
): Promise<PublicRoomDetailResponse> {
  const params = new URLSearchParams();
  if (propertyId) params.set('propertyId', propertyId);
  const qs = params.toString();
  const res = await fetch(
    `${API_BASE_URL}/public/rooms/${encodeURIComponent(roomTypeId)}${qs ? `?${qs}` : ''}`,
    { cache: 'no-store' },
  );
  return parseJsonOrThrow<PublicRoomDetailResponse>(res, 'Unable to load room details');
}

export async function fetchPublicGatewayStatus(): Promise<PublicPaymentGatewayStatus> {
  const res = await fetch(`${API_BASE_URL}/public/payment-gateway/status`, {
    cache: 'no-store',
  });
  return parseJsonOrThrow<PublicPaymentGatewayStatus>(
    res,
    'Unable to verify payment gateway status',
  );
}

export async function fetchPublicAvailability(input: {
  propertyId?: string;
  roomTypeId?: string;
  checkInDate: string;
  checkOutDate: string;
  adults: number;
  children: number;
  rooms: number;
  meals?: string;
}): Promise<PublicAvailabilityResponse> {
  const params = new URLSearchParams({
    checkInDate: input.checkInDate,
    checkOutDate: input.checkOutDate,
    adults: String(input.adults),
    children: String(input.children),
    rooms: String(input.rooms),
  });
  if (input.propertyId) params.set('propertyId', input.propertyId);
  if (input.roomTypeId) params.set('roomTypeId', input.roomTypeId);
  if (input.meals) params.set('meals', input.meals);

  const res = await fetch(`${API_BASE_URL}/public/availability?${params.toString()}`, {
    cache: 'no-store',
  });
  return parseJsonOrThrow<PublicAvailabilityResponse>(res, 'Availability check failed');
}

export async function createOnlineBookingGroup(input: {
  propertyId?: string;
  roomTypeId: string;
  checkInDate: string;
  checkOutDate: string;
  adults: number;
  children: number;
  rooms: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  meals?: string;
  specialRequests?: string;
  idempotencyKey: string;
}): Promise<CreateOnlineBookingResponse> {
  const res = await fetch(`${API_BASE_URL}/public/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow<CreateOnlineBookingResponse>(res, 'Booking creation failed');
}

export async function initiateOnlineBookingPayment(
  groupReference: string,
  input: {
    email: string;
    confirmationCode: string;
    method: 'CARD' | 'MOBILE_WALLET' | 'BANK_TRANSFER' | 'CASH' | 'OTHER';
    idempotencyKey: string;
  },
) {
  const res = await fetch(
    `${API_BASE_URL}/public/bookings/${encodeURIComponent(groupReference)}/payment-attempts`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return parseJsonOrThrow<{
    idempotentReplay: boolean;
    gatewayOutcome?: string;
    attempt: OnlinePaymentAttemptSummary;
  }>(res, 'Payment initiation failed');
}

export async function lookupOnlineBooking(input: {
  bookingReference: string;
  email: string;
  confirmationCode: string;
}): Promise<LookupOnlineBookingResponse> {
  const res = await fetch(`${API_BASE_URL}/public/bookings/lookup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow<LookupOnlineBookingResponse>(res, 'Booking lookup failed');
}

export async function cancelOnlineBooking(
  groupReference: string,
  input: {
    email: string;
    confirmationCode: string;
    reason: string;
  },
): Promise<LookupOnlineBookingResponse> {
  const res = await fetch(
    `${API_BASE_URL}/public/bookings/${encodeURIComponent(groupReference)}/cancel`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return parseJsonOrThrow<LookupOnlineBookingResponse>(res, 'Booking cancellation failed');
}
