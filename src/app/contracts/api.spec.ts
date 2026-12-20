import { describe, expect, it } from 'vitest';
import { isApiErrorResponse } from './api';

describe('contracts/api type guards', () => {
  it('recognizes a valid ApiErrorResponse payload', () => {
    expect(
      isApiErrorResponse({
        code: 'SLOT_UNAVAILABLE',
        message: 'Bay full',
        correlationId: 'corr-123',
        details: { conflictSource: 'SERVICE_BAY_CAPACITY_FULL' },
      }),
    ).toBe(true);
  });

  it('rejects null, primitives, and malformed payloads', () => {
    expect(isApiErrorResponse(null)).toBe(false);
    expect(isApiErrorResponse('error')).toBe(false);
    expect(isApiErrorResponse({ code: 'SLOT_UNAVAILABLE' })).toBe(false);
  });
});
