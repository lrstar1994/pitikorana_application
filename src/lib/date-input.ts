const DISPLAY_DATE_PATTERN = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/;

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function isValidDateParts(day: number, month: number, year: number): boolean {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
  const daysByMonth = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysByMonth[month - 1];
}

export function formatDateInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function isValidDisplayDate(value: string): boolean {
  const match = DISPLAY_DATE_PATTERN.exec(value.trim());
  if (!match) return false;
  return isValidDateParts(Number(match[1]), Number(match[2]), Number(match[3]));
}

export function parseDisplayDateToIso(value: string): string | null {
  const match = DISPLAY_DATE_PATTERN.exec(value.trim());
  if (!match || !isValidDisplayDate(value)) return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function formatIsoDateToDisplay(value: string | null | undefined): string {
  if (!value) return "";
  const match = ISO_DATE_PATTERN.exec(value.trim());
  if (!match || !isValidDateParts(Number(match[3]), Number(match[2]), Number(match[1]))) return "";
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function normalizeStoredDateToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const displayIso = parseDisplayDateToIso(value);
  if (displayIso) return displayIso;
  const match = ISO_DATE_PATTERN.exec(value.trim());
  if (!match || !isValidDateParts(Number(match[3]), Number(match[2]), Number(match[1]))) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}