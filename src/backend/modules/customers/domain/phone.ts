import { DomainError } from '@/backend/shared/domain/errors';

export function normalisePhone(value: string) {
  const trimmed = value.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) throw new DomainError('INVALID_PHONE', 'Phone number must contain 7 to 15 digits.');
  return digits;
}

export function validatePrimaryPhones(phones: Array<{ isPrimary: boolean }>) {
  if (phones.filter((phone) => phone.isPrimary).length !== 1) throw new DomainError('INVALID_PRIMARY_PHONE', 'Exactly one phone number must be primary.');
}
