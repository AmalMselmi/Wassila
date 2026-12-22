import { describe, expect, it } from 'vitest';
import { errorCode, invalidFields } from '../utils/errors.js';
import { isSixDigitCode, passwordProblem, USERNAME_PATTERN } from '../utils/validation.js';

describe('errorCode', () => {
  it('returns the code sent by the API', () => {
    expect(errorCode({ response: { data: { error: { code: 'OTP_INVALID' } } } })).toBe('OTP_INVALID');
  });

  it('reports a network problem when there was no response', () => {
    expect(errorCode({ request: {} })).toBe('NETWORK_ERROR');
  });

  it('falls back to UNKNOWN', () => {
    expect(errorCode({})).toBe('UNKNOWN');
    expect(errorCode(undefined)).toBe('UNKNOWN');
  });
});

describe('invalidFields', () => {
  it('lists the rejected top-level fields', () => {
    const error = {
      response: {
        data: {
          error: {
            details: [
              { field: 'body.username', message: 'x' },
              { field: 'body.expertProfile.seats', message: 'y' },
            ],
          },
        },
      },
    };
    expect(invalidFields(error)).toEqual({ username: true, expertProfile: true });
  });

  it('returns nothing when there are no details', () => {
    expect(invalidFields({ response: { data: { error: {} } } })).toEqual({});
    expect(invalidFields(undefined)).toEqual({});
  });
});

describe('validation helpers', () => {
  it('flags passwords shorter than 10 characters', () => {
    expect(passwordProblem('short1')).toBe('validation.passwordMin');
    expect(passwordProblem('long-enough-123')).toBeNull();
  });

  it('accepts exactly six digits for a code', () => {
    expect(isSixDigitCode('123456')).toBe(true);
    expect(isSixDigitCode(' 123456 ')).toBe(true);
    expect(isSixDigitCode('12345')).toBe(false);
    expect(isSixDigitCode('12345a')).toBe(false);
  });

  it('accepts usernames of 3 to 30 allowed characters only', () => {
    expect(USERNAME_PATTERN.test('salma.sfax')).toBe(true);
    expect(USERNAME_PATTERN.test('ab')).toBe(false);
    expect(USERNAME_PATTERN.test('has space')).toBe(false);
    expect(USERNAME_PATTERN.test('a'.repeat(31))).toBe(false);
  });
});