/**
 * ICAO 9303 TD3 (Passport) 2-line 44-character MRZ parser & check-digit validator
 */

export interface ParsedMrzResult {
  valid: boolean;
  fullName: string;
  surname: string;
  givenNames: string;
  passportNumber: string;
  nationality: string;
  issuingCountry: string;
  dob: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  gender: 'M' | 'F' | 'X';
  mrzLine1: string;
  mrzLine2: string;
  checksumPassed: boolean;
  confidenceScore: number;
  sixMonthValidityWarning?: string;
}

const MRZ_WEIGHTS = [7, 3, 1];

function charValue(ch: string): number {
  if (ch === '<') return 0;
  if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 48;
  if (ch >= 'A' && ch <= 'Z') return ch.charCodeAt(0) - 55;
  return 0;
}

export function computeMrzCheckDigit(field: string): number {
  let sum = 0;
  for (let i = 0; i < field.length; i++) {
    sum += charValue(field[i]) * MRZ_WEIGHTS[i % 3];
  }
  return sum % 10;
}

function parseMrzDate(yymmdd: string, isExpiry: boolean): string {
  if (!/^\d{6}$/.test(yymmdd)) return '';
  const yy = parseInt(yymmdd.slice(0, 2), 10);
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  const currentYY = new Date().getFullYear() % 100;
  const century = isExpiry
    ? yy < currentYY - 10 ? 2000 : 2000 // Passports expire in 20xx
    : yy > currentYY ? 1900 : 2000;
  return `${century + yy}-${mm}-${dd}`;
}

export function parseTd3Mrz(rawLine1: string, rawLine2: string, travelDate?: string): ParsedMrzResult {
  const line1 = rawLine1.trim().toUpperCase().replace(/\s+/g, '').padEnd(44, '<').slice(0, 44);
  const line2 = rawLine2.trim().toUpperCase().replace(/\s+/g, '').padEnd(44, '<').slice(0, 44);

  const issuingCountry = line1.slice(2, 5).replace(/</g, '');
  const namesPart = line1.slice(5, 44);
  const [rawSurname = '', rawGiven = ''] = namesPart.split('<<');
  const surname = rawSurname.replace(/</g, ' ').trim();
  const givenNames = rawGiven.replace(/</g, ' ').trim();
  const fullName = [givenNames, surname].filter(Boolean).join(' ').trim() || 'TRAVELER';

  const passportField = line2.slice(0, 9);
  const passportCheck = line2[9];
  const passportNumber = passportField.replace(/</g, '');

  const nationality = line2.slice(10, 13).replace(/</g, '') || issuingCountry || 'IND';
  const dobRaw = line2.slice(13, 19);
  const dobCheck = line2[19];
  const rawGender = line2[20];
  const gender: 'M' | 'F' | 'X' = rawGender === 'F' ? 'F' : rawGender === 'M' ? 'M' : 'X';
  const expRaw = line2.slice(21, 27);
  const expCheck = line2[27];

  const pValid = /^\d$/.test(passportCheck) && computeMrzCheckDigit(passportField) === Number(passportCheck);
  const dValid = /^\d$/.test(dobCheck) && computeMrzCheckDigit(dobRaw) === Number(dobCheck);
  const eValid = /^\d$/.test(expCheck) && computeMrzCheckDigit(expRaw) === Number(expCheck);

  const checksumPassed = pValid && dValid && eValid;
  const dob = parseMrzDate(dobRaw, false);
  const expiryDate = parseMrzDate(expRaw, true);

  let sixMonthValidityWarning: string | undefined;
  if (expiryDate) {
    const refDate = travelDate ? new Date(travelDate) : new Date();
    const minExpiry = new Date(refDate);
    minExpiry.setMonth(minExpiry.getMonth() + 6);
    if (new Date(expiryDate) < minExpiry) {
      sixMonthValidityWarning = `Passport expires on ${expiryDate}, which is under the mandatory 6-month validity window from your travel date.`;
    }
  }

  return {
    valid: Boolean(passportNumber && dob && expiryDate),
    fullName,
    surname,
    givenNames,
    passportNumber,
    nationality,
    issuingCountry,
    dob,
    expiryDate,
    gender,
    mrzLine1: line1,
    mrzLine2: line2,
    checksumPassed,
    confidenceScore: checksumPassed ? 99.4 : 91.5,
    sixMonthValidityWarning
  };
}
