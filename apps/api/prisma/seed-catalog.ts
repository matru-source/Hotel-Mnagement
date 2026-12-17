import { PERMISSION_CODES, SYSTEM_ROLE_CODES } from '@hrms/shared';

export interface PermissionSeedDefinition {
  code: string;
  module: string;
  description: string;
}

export interface RoleSeedDefinition {
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissions: string[];
}

export const PERMISSION_CATALOG: PermissionSeedDefinition[] = [
  {
    code: PERMISSION_CODES.ORGANIZATION_MANAGE,
    module: 'MASTER_ADMIN',
    description: 'Manage organization settings and metadata',
  },
  {
    code: PERMISSION_CODES.PROPERTY_VIEW,
    module: 'MASTER_ADMIN',
    description: 'View hotel and restaurant properties',
  },
  {
    code: PERMISSION_CODES.PROPERTY_MANAGE,
    module: 'MASTER_ADMIN',
    description: 'Create and update hotel and restaurant properties',
  },
  {
    code: PERMISSION_CODES.USER_VIEW,
    module: 'MASTER_ADMIN',
    description: 'View authorized staff users',
  },
  {
    code: PERMISSION_CODES.USER_MANAGE,
    module: 'MASTER_ADMIN',
    description: 'Create, update, and deactivate staff users',
  },
  {
    code: PERMISSION_CODES.ROLE_VIEW,
    module: 'MASTER_ADMIN',
    description: 'View roles and permission assignments',
  },
  {
    code: PERMISSION_CODES.ROLE_MANAGE,
    module: 'MASTER_ADMIN',
    description: 'Manage roles and permissions',
  },
  {
    code: PERMISSION_CODES.AUDIT_VIEW,
    module: 'MASTER_ADMIN',
    description: 'View system audit logs',
  },
  {
    code: PERMISSION_CODES.SETTINGS_MANAGE,
    module: 'MASTER_ADMIN',
    description: 'Manage property settings, GST, service charges, and checkout rules',
  },
  {
    code: PERMISSION_CODES.REPORTS_VIEW,
    module: 'MASTER_ADMIN',
    description: 'View revenue, occupancy, kitchen, and procurement reports',
  },

  // Critical Security Permission: Only Super Admin / Master Manager can approve cancellations
  {
    code: PERMISSION_CODES.FOOD_ORDER_CANCEL_REQUEST,
    module: 'CANCELLATION',
    description: 'Submit a food order cancellation request for Super Admin review',
  },
  {
    code: PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE,
    module: 'CANCELLATION',
    description: 'Approve or reject food order cancellation requests (Super Admin / Master Manager only)',
  },
  {
    code: PERMISSION_CODES.ROOM_BOOKING_CANCEL_REQUEST,
    module: 'CANCELLATION',
    description: 'Submit a room booking cancellation request for Super Admin review',
  },
  {
    code: PERMISSION_CODES.ROOM_BOOKING_CANCEL_APPROVE,
    module: 'CANCELLATION',
    description: 'Approve or reject room booking cancellation requests (Super Admin only)',
  },
  {
    code: PERMISSION_CODES.ROOM_BOOKING_MANAGE,
    module: 'RECEPTION',
    description: 'Manage hotel room bookings and check-in/check-out',
  },
  {
    code: PERMISSION_CODES.ROOM_CLEANING_MANAGE,
    module: 'RECEPTION',
    description: 'Manage room cleaning statuses and housekeeping schedules',
  },
  {
    code: PERMISSION_CODES.ROOM_SUPERVISOR_VERIFY,
    module: 'RECEPTION',
    description: 'Inspect cleaned rooms and mark them verified and ready for booking',
  },
  {
    code: PERMISSION_CODES.GUEST_MANAGE,
    module: 'RECEPTION',
    description: 'Manage guest profiles and records',
  },
  {
    code: PERMISSION_CODES.PAYMENT_MANAGE,
    module: 'RECEPTION',
    description: 'Record payments and print receipts',
  },
  {
    code: PERMISSION_CODES.FOLIO_MANAGE,
    module: 'RECEPTION',
    description: 'Manage guest room folios and room billing',
  },
  {
    code: PERMISSION_CODES.ROOM_QR_ORDER_APPROVE,
    module: 'RECEPTION',
    description: 'Approve or reject incoming Hotel Room QR food orders',
  },
  {
    code: PERMISSION_CODES.RESTAURANT_INVOICE_MANAGE,
    module: 'RECEPTION',
    description: 'Generate separate restaurant invoices for food orders',
  },
  {
    code: PERMISSION_CODES.KITCHEN_ORDER_VIEW,
    module: 'KITCHEN',
    description: 'View approved food orders routed to kitchen',
  },
  {
    code: PERMISSION_CODES.KITCHEN_ORDER_PREPARE,
    module: 'KITCHEN',
    description: 'Update kitchen food preparation and completion statuses',
  },
  {
    code: PERMISSION_CODES.KITCHEN_TICKET_PRINT,
    module: 'KITCHEN',
    description: 'Print kitchen order tickets',
  },
  {
    code: PERMISSION_CODES.KITCHEN_BILLING_MANAGE,
    module: 'KITCHEN',
    description: 'Generate restaurant bills, record cash/online payments, and print thermal receipts at Kitchen Counter',
  },
  {
    code: PERMISSION_CODES.WAITER_ORDER_CREATE,
    module: 'WAITER',
    description: 'Create restaurant orders and track kitchen status',
  },
  {
    code: PERMISSION_CODES.TABLE_QR_ORDER_CONFIRM,
    module: 'WAITER',
    description: 'Confirm customer Table QR food orders before sending to kitchen',
  },
  {
    code: PERMISSION_CODES.PROCUREMENT_PO_MANAGE,
    module: 'PROCUREMENT',
    description: 'Create and manage purchase orders',
  },
  {
    code: PERMISSION_CODES.PROCUREMENT_PO_APPROVE,
    module: 'PROCUREMENT',
    description: 'Approve or reject purchase orders submitted by Procurement Manager',
  },
  {
    code: PERMISSION_CODES.PROCUREMENT_GOODS_RECEIVE,
    module: 'PROCUREMENT',
    description: 'Receive purchased goods and verify received quantities',
  },
  {
    code: PERMISSION_CODES.PROCUREMENT_STOCK_UPDATE,
    module: 'PROCUREMENT',
    description: 'Update inventory stock levels from verified procurement',
  },
  {
    code: PERMISSION_CODES.PROCUREMENT_OVERSIGHT,
    module: 'PROCUREMENT',
    description: 'Oversight over procurement operations and records',
  },
];

export const SYSTEM_ROLE_DEFINITIONS: RoleSeedDefinition[] = [
  {
    code: SYSTEM_ROLE_CODES.MASTER_MANAGER,
    name: 'Master Manager',
    description:
      'Authorized Master Manager with master management, procurement oversight, and exclusive food order cancellation approval.',
    isSystem: true,
    permissions: [
      PERMISSION_CODES.ORGANIZATION_MANAGE,
      PERMISSION_CODES.PROPERTY_VIEW,
      PERMISSION_CODES.PROPERTY_MANAGE,
      PERMISSION_CODES.USER_VIEW,
      PERMISSION_CODES.USER_MANAGE,
      PERMISSION_CODES.ROLE_VIEW,
      PERMISSION_CODES.ROLE_MANAGE,
      PERMISSION_CODES.AUDIT_VIEW,
      PERMISSION_CODES.FOOD_ORDER_CANCEL_REQUEST,
      PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE,
      PERMISSION_CODES.PROCUREMENT_OVERSIGHT,
      PERMISSION_CODES.ROOM_BOOKING_MANAGE,
      PERMISSION_CODES.ROOM_CLEANING_MANAGE,
      PERMISSION_CODES.GUEST_MANAGE,
      PERMISSION_CODES.PAYMENT_MANAGE,
      PERMISSION_CODES.FOLIO_MANAGE,
      PERMISSION_CODES.ROOM_QR_ORDER_APPROVE,
      PERMISSION_CODES.RESTAURANT_INVOICE_MANAGE,
      PERMISSION_CODES.KITCHEN_ORDER_VIEW,
      PERMISSION_CODES.WAITER_ORDER_CREATE,
      PERMISSION_CODES.TABLE_QR_ORDER_CONFIRM,
      PERMISSION_CODES.PROCUREMENT_PO_MANAGE,
    ],
  },
  {
    code: SYSTEM_ROLE_CODES.SUPER_ADMIN,
    name: 'Super Admin',
    description:
      'Single master system administrator managing properties, masters, GST/settings, approvals (food/room cancellations & procurement), and reports.',
    isSystem: true,
    permissions: [
      PERMISSION_CODES.ORGANIZATION_MANAGE,
      PERMISSION_CODES.PROPERTY_VIEW,
      PERMISSION_CODES.PROPERTY_MANAGE,
      PERMISSION_CODES.USER_VIEW,
      PERMISSION_CODES.USER_MANAGE,
      PERMISSION_CODES.ROLE_VIEW,
      PERMISSION_CODES.ROLE_MANAGE,
      PERMISSION_CODES.AUDIT_VIEW,
      PERMISSION_CODES.SETTINGS_MANAGE,
      PERMISSION_CODES.REPORTS_VIEW,
      PERMISSION_CODES.FOOD_ORDER_CANCEL_REQUEST,
      PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE,
      PERMISSION_CODES.ROOM_BOOKING_CANCEL_REQUEST,
      PERMISSION_CODES.ROOM_BOOKING_CANCEL_APPROVE,
      PERMISSION_CODES.PROCUREMENT_PO_APPROVE,
      PERMISSION_CODES.PROCUREMENT_OVERSIGHT,
      PERMISSION_CODES.ROOM_BOOKING_MANAGE,
      PERMISSION_CODES.ROOM_CLEANING_MANAGE,
      PERMISSION_CODES.ROOM_SUPERVISOR_VERIFY,
      PERMISSION_CODES.GUEST_MANAGE,
      PERMISSION_CODES.PAYMENT_MANAGE,
      PERMISSION_CODES.FOLIO_MANAGE,
      PERMISSION_CODES.ROOM_QR_ORDER_APPROVE,
      PERMISSION_CODES.RESTAURANT_INVOICE_MANAGE,
      PERMISSION_CODES.KITCHEN_ORDER_VIEW,
      PERMISSION_CODES.KITCHEN_ORDER_PREPARE,
      PERMISSION_CODES.KITCHEN_TICKET_PRINT,
      PERMISSION_CODES.KITCHEN_BILLING_MANAGE,
      PERMISSION_CODES.WAITER_ORDER_CREATE,
      PERMISSION_CODES.TABLE_QR_ORDER_CONFIRM,
      PERMISSION_CODES.PROCUREMENT_PO_MANAGE,
      PERMISSION_CODES.PROCUREMENT_GOODS_RECEIVE,
      PERMISSION_CODES.PROCUREMENT_STOCK_UPDATE,
    ],
  },
  {
    code: SYSTEM_ROLE_CODES.RECEPTION,
    name: 'Reception',
    description:
      'Front desk staff managing room bookings, stay extensions, guests, payments, Room QR order approvals, and folios/invoices.',
    isSystem: true,
    permissions: [
      PERMISSION_CODES.PROPERTY_VIEW,
      PERMISSION_CODES.ROOM_BOOKING_MANAGE,
      PERMISSION_CODES.ROOM_BOOKING_CANCEL_REQUEST,
      PERMISSION_CODES.ROOM_CLEANING_MANAGE,
      PERMISSION_CODES.GUEST_MANAGE,
      PERMISSION_CODES.PAYMENT_MANAGE,
      PERMISSION_CODES.FOLIO_MANAGE,
      PERMISSION_CODES.ROOM_QR_ORDER_APPROVE,
      PERMISSION_CODES.RESTAURANT_INVOICE_MANAGE,
      PERMISSION_CODES.FOOD_ORDER_CANCEL_REQUEST,
    ],
  },
  {
    code: SYSTEM_ROLE_CODES.ROOM_SUPERVISOR,
    name: 'Room Supervisor',
    description:
      'Housekeeping supervisor inspecting cleaned rooms and marking them verified and ready.',
    isSystem: true,
    permissions: [
      PERMISSION_CODES.PROPERTY_VIEW,
      PERMISSION_CODES.ROOM_CLEANING_MANAGE,
      PERMISSION_CODES.ROOM_SUPERVISOR_VERIFY,
    ],
  },
  {
    code: SYSTEM_ROLE_CODES.KITCHEN,
    name: 'Kitchen',
    description:
      'Kitchen staff viewing approved food orders, preparing food, printing KOT, and generating Kitchen Counter bills.',
    isSystem: true,
    permissions: [
      PERMISSION_CODES.PROPERTY_VIEW,
      PERMISSION_CODES.KITCHEN_ORDER_VIEW,
      PERMISSION_CODES.KITCHEN_ORDER_PREPARE,
      PERMISSION_CODES.KITCHEN_TICKET_PRINT,
      PERMISSION_CODES.KITCHEN_BILLING_MANAGE,
      PERMISSION_CODES.FOOD_ORDER_CANCEL_REQUEST,
    ],
  },
  {
    code: SYSTEM_ROLE_CODES.WAITER,
    name: 'Waiter',
    description:
      'Restaurant service staff creating waiter orders and confirming customer Table QR orders. Cannot approve food cancellations.',
    isSystem: true,
    permissions: [
      PERMISSION_CODES.PROPERTY_VIEW,
      PERMISSION_CODES.WAITER_ORDER_CREATE,
      PERMISSION_CODES.TABLE_QR_ORDER_CONFIRM,
      PERMISSION_CODES.FOOD_ORDER_CANCEL_REQUEST,
    ],
  },
  {
    code: SYSTEM_ROLE_CODES.PROCUREMENT,
    name: 'Procurement',
    description:
      'Procurement staff managing purchase orders, verifying received goods, and updating stock.',
    isSystem: true,
    permissions: [
      PERMISSION_CODES.PROPERTY_VIEW,
      PERMISSION_CODES.PROCUREMENT_PO_MANAGE,
      PERMISSION_CODES.PROCUREMENT_GOODS_RECEIVE,
      PERMISSION_CODES.PROCUREMENT_STOCK_UPDATE,
    ],
  },
];
