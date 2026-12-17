import { SetMetadata } from '@nestjs/common';

export const PROPERTY_ACCESS_FIELD_KEY = 'propertyAccessField';

export const RequirePropertyAccess = (fieldName = 'propertyId') =>
  SetMetadata(PROPERTY_ACCESS_FIELD_KEY, fieldName);
