import type { IsoWeekday } from './types';

const YMD_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(num: number): string {
  return String(num).padStart(2, '0');
}

export function isValidLocalDateString(ymd: string): boolean {
  const match = YMD_PATTERN.exec(ymd);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
}

function parseYmdToLocalDate(ymd: string): Date {
  const match = YMD_PATTERN.exec(ymd);
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD date string: ${ymd}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error(`Out-of-range calendar date: ${ymd}`);
  }
  return date;
}

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  return `${year}-${month}-${day}`;
}

export function shiftLocalDate(ymd: string, deltaDays: number): string {
  const date = parseYmdToLocalDate(ymd);
  date.setDate(date.getDate() + Math.trunc(deltaDays));
  return getLocalDateString(date);
}

export function getIsoWeekday(ymd: string): IsoWeekday {
  const date = parseYmdToLocalDate(ymd);
  const day = date.getDay();
  return (day === 0 ? 7 : day) as IsoWeekday;
}

export function getTrailingDateRange(endYmd: string, days: number): string[] {
  const count = Math.max(1, Math.trunc(days));
  const result: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    result.push(shiftLocalDate(endYmd, -offset));
  }
  return result;
}

export function parseStepCountFromClipboard(rawText: string): number | null {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return null;
  }

  // (1) Remove YYYY/MM/DD, YYYY-MM-DD and MM/DD, MM-DD date fragments
  let cleaned = rawText
    .replace(/\d{4}[/-]\d{1,2}[/-]\d{1,2}/g, ' ')
    .replace(/\d{1,2}[/-]\d{1,2}/g, ' ');

  // (2) Remove HH:MM(:SS) time fragments
  cleaned = cleaned.replace(/\d{1,2}:\d{2}(?::\d{2})?/g, ' ');

  // (3) Strip thousands commas between digits followed by 3 digits
  cleaned = cleaned.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');

  // (4) Extract integers and return the last one within 0..150000
  const matches = cleaned.match(/\d+/g);
  if (!matches) {
    return null;
  }

  let candidate: number | null = null;
  for (const token of matches) {
    const num = Number(token);
    if (Number.isInteger(num) && num >= 0 && num <= 150000) {
      candidate = num;
    }
  }

  return candidate;
}

export function redactSecrets(text: string): string {
  return text.replace(/AIza[A-Za-z0-9_-]{20,}/g, '[REDACTED_KEY]');
}
