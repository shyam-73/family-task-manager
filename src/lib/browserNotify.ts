export type NotifyState = 'unsupported' | 'granted' | 'denied' | 'default';
export const notifyState = (): NotifyState => (typeof Notification === 'undefined' ? 'unsupported' : (Notification.permission as NotifyState));
export async function requestNotifyPermission(): Promise<NotifyState> {
  if (typeof Notification === 'undefined') return 'unsupported';
  return (await Notification.requestPermission()) as NotifyState;
}
/** Works only while the app/tab is open. A static site cannot deliver background push (documented in README). */
export function showBrowserNotification(title: string, body: string, tag?: string) {
  if (notifyState() !== 'granted') return;
  try { new Notification(title, { body, tag, icon: undefined }); } catch { /* some mobile browsers require a service worker */ }
}
