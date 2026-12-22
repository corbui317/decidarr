import { describe, it, expect } from 'vitest';
import { isAuthError, SessionError } from '@/lib/auth-errors';

describe('isAuthError', () => {
  it('recognizes session errors by type, not by message text', () => {
    expect(isAuthError(new SessionError('UNAUTHORIZED'))).toBe(true);
    expect(isAuthError(new SessionError('APP_NOT_CONFIGURED'))).toBe(true);
    expect(isAuthError(new Error('Unauthorized'))).toBe(false);
    expect(isAuthError(new Error('Something else'))).toBe(false);
  });
});

