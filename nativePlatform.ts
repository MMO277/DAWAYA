/** Tiny native-container check for the shell (no alarm service import). */
export function isNativePlatform(): boolean {
  if (typeof window === 'undefined') return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any;
  if (w.AndroidAlarmBridge && typeof w.AndroidAlarmBridge.scheduleExactAlarm === 'function') return true;
  const cap = w.Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}
