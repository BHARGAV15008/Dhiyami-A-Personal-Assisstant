/**
 * Web-compatible stub for the Tauri desktop auto-updater.
 * Desktop auto-updates are disabled in the browser runtime.
 */

const STORAGE_KEY = 'dhiyami-disable-auto-update';

export function isAutoUpdateDisabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

export function setAutoUpdateDisabled(disabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, disabled ? '1' : '0');
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function UpdateChecker() {
  return null;
}
