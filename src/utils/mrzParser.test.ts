import { describe, it, expect } from 'vitest';
import { parsePassportMrz, calcMrzCheckDigit, checkSixMonthValidity, extractMrzFromOcrText } from './mrzParser';

describe('ICAO 9303 TD3 MRZ Parser', () => {
  it('computes valid ICAO MRZ check digits', () => {
    expect(calcMrzCheckDigit('L898902C3')).toBe(6);
    expect(calcMrzCheckDigit('740812')).toBe(2);
    expect(calcMrzCheckDigit('120415')).toBe(9);
  });

  it('parses a valid 2-line TD3 passport MRZ and passes checksums', () => {
    const l1 = 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<';
    const l2 = 'L898902C36UTO7408122F1204159ZE184226B<<<<<10';
    const parsed = parsePassportMrz(l1, l2, '2011-01-01');
    expect(parsed.valid).toBe(true);
    expect(parsed.fullName).toBe('ANNA MARIA ERIKSSON');
    expect(parsed.passportNumber).toBe('L898902C3');
    expect(parsed.nationality).toBe('UTO');
    expect(parsed.gender).toBe('F');
    expect(parsed.dob).toBe('1974-08-12');
    expect(parsed.expiryDate).toBe('2012-04-15');
    expect(parsed.checksumPassed).toBe(true);
    expect(parsed.sixMonthValidityWarning).toBeUndefined();
  });

  it('flags passports expiring within 6 months of travel date', () => {
    const warning = checkSixMonthValidity('2027-02-01', '2026-11-30');
    expect(warning).toContain('6 months');
    const ok = checkSixMonthValidity('2027-08-01', '2026-11-30');
    expect(ok).toBeUndefined();
  });

  it('extracts TD3 MRZ from noisy multi-line OCR text', () => {
    const noisyOcr = `
      REPUBLIC OF INDIA
      SURNAME: KUMAR
      P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<
      L898902C36UTO7408122F1204159ZE184226B<<<<<10
    `;
    const extracted = extractMrzFromOcrText(noisyOcr, '2011-01-01');
    expect(extracted).not.toBeNull();
    expect(extracted?.fullName).toBe('ANNA MARIA ERIKSSON');
    expect(extracted?.passportNumber).toBe('L898902C3');
  });
});
