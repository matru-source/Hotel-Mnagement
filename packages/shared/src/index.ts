export const SYSTEM_ROLE_CODES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  MASTER_MANAGER: 'MASTER_MANAGER',
  RECEPTION: 'RECEPTION',
  ROOM_SUPERVISOR: 'ROOM_SUPERVISOR',
  KITCHEN: 'KITCHEN',
  WAITER: 'WAITER',
  PROCUREMENT: 'PROCUREMENT',
} as const;

export type SystemRoleCode = (typeof SYSTEM_ROLE_CODES)[keyof typeof SYSTEM_ROLE_CODES];

export const PERMISSION_CODES = {
  // Organization, Property & Master Management
  ORGANIZATION_MANAGE: 'ORGANIZATION_MANAGE',
  PROPERTY_VIEW: 'PROPERTY_VIEW',
  PROPERTY_MANAGE: 'PROPERTY_MANAGE',
  USER_VIEW: 'USER_VIEW',
  USER_MANAGE: 'USER_MANAGE',
  ROLE_VIEW: 'ROLE_VIEW',
  ROLE_MANAGE: 'ROLE_MANAGE',
  AUDIT_VIEW: 'AUDIT_VIEW',
  SETTINGS_MANAGE: 'SETTINGS_MANAGE',
  REPORTS_VIEW: 'REPORTS_VIEW',

  // Critical Security Permission: Only Super Admin / Master Manager can approve cancellations
  FOOD_ORDER_CANCEL_REQUEST: 'FOOD_ORDER_CANCEL_REQUEST',
  FOOD_ORDER_CANCEL_APPROVE: 'FOOD_ORDER_CANCEL_APPROVE',
  ROOM_BOOKING_CANCEL_REQUEST: 'ROOM_BOOKING_CANCEL_REQUEST',
  ROOM_BOOKING_CANCEL_APPROVE: 'ROOM_BOOKING_CANCEL_APPROVE',

  // Reception & Room Supervisor Module
  ROOM_BOOKING_MANAGE: 'ROOM_BOOKING_MANAGE',
  ROOM_CLEANING_MANAGE: 'ROOM_CLEANING_MANAGE',
  ROOM_SUPERVISOR_VERIFY: 'ROOM_SUPERVISOR_VERIFY',
  GUEST_MANAGE: 'GUEST_MANAGE',
  PAYMENT_MANAGE: 'PAYMENT_MANAGE',
  FOLIO_MANAGE: 'FOLIO_MANAGE',
  ROOM_QR_ORDER_APPROVE: 'ROOM_QR_ORDER_APPROVE',
  RESTAURANT_INVOICE_MANAGE: 'RESTAURANT_INVOICE_MANAGE',

  // Kitchen Module
  KITCHEN_ORDER_VIEW: 'KITCHEN_ORDER_VIEW',
  KITCHEN_ORDER_PREPARE: 'KITCHEN_ORDER_PREPARE',
  KITCHEN_TICKET_PRINT: 'KITCHEN_TICKET_PRINT',
  KITCHEN_BILLING_MANAGE: 'KITCHEN_BILLING_MANAGE',

  // Waiter & Restaurant Table QR
  WAITER_ORDER_CREATE: 'WAITER_ORDER_CREATE',
  TABLE_QR_ORDER_CONFIRM: 'TABLE_QR_ORDER_CONFIRM',

  // Procurement Module
  PROCUREMENT_PO_MANAGE: 'PROCUREMENT_PO_MANAGE',
  PROCUREMENT_PO_APPROVE: 'PROCUREMENT_PO_APPROVE',
  PROCUREMENT_GOODS_RECEIVE: 'PROCUREMENT_GOODS_RECEIVE',
  PROCUREMENT_STOCK_UPDATE: 'PROCUREMENT_STOCK_UPDATE',
  PROCUREMENT_OVERSIGHT: 'PROCUREMENT_OVERSIGHT',
} as const;

export type PermissionCode = (typeof PERMISSION_CODES)[keyof typeof PERMISSION_CODES];

export const RESTRICTED_CANCELLATION_APPROVAL_ROLES: readonly SystemRoleCode[] = [
  SYSTEM_ROLE_CODES.SUPER_ADMIN,
  SYSTEM_ROLE_CODES.MASTER_MANAGER,
];

export const NON_CANCELLATION_APPROVER_SYSTEM_ROLES: readonly SystemRoleCode[] = [
  SYSTEM_ROLE_CODES.RECEPTION,
  SYSTEM_ROLE_CODES.ROOM_SUPERVISOR,
  SYSTEM_ROLE_CODES.KITCHEN,
  SYSTEM_ROLE_CODES.WAITER,
  SYSTEM_ROLE_CODES.PROCUREMENT,
];

export enum PropertyType {
  HOTEL = 'HOTEL',
  RESTAURANT = 'RESTAURANT',
  HOTEL_AND_RESTAURANT = 'HOTEL_AND_RESTAURANT',
}

export interface JwtUserPayload {
  sub: string;
  organizationId: string;
  email: string;
  username: string;
  roles: string[];
  permissions: string[];
  propertyIds: string[];
  hasOrgWideAccess: boolean;
}

export interface AuthTokensDto {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

export interface AuthenticatedUserProfile {
  id: string;
  organizationId: string;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  organization: {
    id: string;
    name: string;
    slug: string;
  };
  propertyAssignments: Array<{
    id: string;
    propertyId: string | null;
    propertyName: string | null;
    propertyCode: string | null;
    roleId: string;
    roleCode: string;
    roleName: string;
  }>;
  roles: string[];
  permissions: string[];
}
