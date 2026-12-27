import { afterEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../../server/config.js';

const originalTimezone = process.env.APP_TIMEZONE;
const originalCurrency = process.env.CURRENCY;

afterEach(() => {
  if (originalTimezone === undefined) delete process.env.APP_TIMEZONE;
  else process.env.APP_TIMEZONE = originalTimezone;
  if (originalCurrency === undefined) delete process.env.CURRENCY;
  else process.env.CURRENCY = originalCurrency;
});

describe('loadEnv', () => {
  it('defaults APP_TIMEZONE to Asia/Kolkata and CURRENCY to INR', () => {
    delete process.env.APP_TIMEZONE;
    delete process.env.CURRENCY;
    const env = loadEnv();
    expect(env.APP_TIMEZONE).toBe('Asia/Kolkata');
    expect(env.CURRENCY).toBe('INR');
  });

  it('accepts a valid ISO 4217 currency code', () => {
    process.env.CURRENCY = 'USD';
    expect(loadEnv().CURRENCY).toBe('USD');
  });

  it('rejects an invalid CURRENCY', () => {
    process.env.CURRENCY = 'NOTACURRENCY';
    expect(() => loadEnv()).toThrow(/CURRENCY/);
  });

  it('accepts any valid IANA APP_TIMEZONE', () => {
    process.env.APP_TIMEZONE = 'America/New_York';
    expect(loadEnv().APP_TIMEZONE).toBe('America/New_York');
  });

  it('rejects an invalid APP_TIMEZONE', () => {
    process.env.APP_TIMEZONE = 'Mars/Phobos';
    expect(() => loadEnv()).toThrow(/APP_TIMEZONE/);
    process.env.APP_TIMEZONE = '+05:30';
    expect(() => loadEnv()).toThrow(/APP_TIMEZONE/);
  });
});
