import { redactSecrets } from '../domain/dateAndParsers';
import type { DiagnosticLogEntry } from '../domain/types';

export const DIAGNOSTIC_STORAGE_KEY = 'dml3_diag_logs';
const MAX_DIAGNOSTIC_ENTRIES = 50;

let memoryLogs: DiagnosticLogEntry[] = [];

function isDiagnosticEntry(item: unknown): item is DiagnosticLogEntry {
  if (typeof item !== 'object' || item === null) {
    return false;
  }
  const record = item as Record<string, unknown>;
  return (
    typeof record.timestamp === 'string' &&
    typeof record.scope === 'string' &&
    typeof record.message === 'string'
  );
}

export function reloadDiagnosticLogsFromStorage(): void {
  try {
    if (typeof localStorage === 'undefined') {
      return;
    }
    const raw = localStorage.getItem(DIAGNOSTIC_STORAGE_KEY);
    if (!raw) {
      memoryLogs = [];
      return;
    }
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      memoryLogs = parsed
        .filter(isDiagnosticEntry)
        .slice(-MAX_DIAGNOSTIC_ENTRIES)
        .map((entry) => ({
          timestamp: entry.timestamp,
          scope: redactSecrets(entry.scope),
          message: redactSecrets(entry.message),
        }));
    }
  } catch {
    // Keep existing in-memory buffer when localStorage is unavailable or corrupt.
  }
}

function persistLogsToLocalStorage(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DIAGNOSTIC_STORAGE_KEY, JSON.stringify(memoryLogs));
    }
  } catch {
    // Retain in-memory ring buffer even if localStorage throws.
  }
}

reloadDiagnosticLogsFromStorage();

export function appendDiagnosticLog(
  scope: string,
  message: string,
  nowIso: string = new Date().toISOString(),
): DiagnosticLogEntry {
  const entry: DiagnosticLogEntry = {
    timestamp: nowIso,
    scope: redactSecrets(String(scope)),
    message: redactSecrets(String(message)),
  };

  memoryLogs.push(entry);
  if (memoryLogs.length > MAX_DIAGNOSTIC_ENTRIES) {
    memoryLogs.splice(0, memoryLogs.length - MAX_DIAGNOSTIC_ENTRIES);
  }

  persistLogsToLocalStorage();
  return entry;
}

export function getDiagnosticLogs(): DiagnosticLogEntry[] {
  return memoryLogs.map((entry) => ({ ...entry }));
}

export function getDiagnosticReport(): string {
  if (memoryLogs.length === 0) {
    return '目前尚無錯誤診斷紀錄。';
  }
  return memoryLogs
    .map((entry) => `[${entry.timestamp}] [${entry.scope}] ${entry.message}`)
    .join('\n');
}

export function clearDiagnosticLogs(): void {
  memoryLogs = [];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(DIAGNOSTIC_STORAGE_KEY);
    }
  } catch {
    // Ignore storage removal errors when localStorage is unavailable.
  }
}
