import { useCallback, useEffect, useRef, useState } from 'react';
import { endSession, pushLocation, reportIssue, startSession } from '../services/location';
import { friendly } from '../lib/errors';

export type ShareState = 'off' | 'starting' | 'live' | 'denied' | 'unavailable' | 'unsupported' | 'error';
/**
 * Consent-based location sharing that runs ONLY while the app is visible.
 * - starts after an explicit user action (consent)
 * - stops immediately when the tab is hidden / the page is closed (no background tracking exists in browsers)
 */
export function useLocationSharing(roomId: string | undefined, enabledByRoom: boolean) {
  const [state, setState] = useState<ShareState>(() => (navigator.geolocation ? 'off' : 'unsupported'));
  const [msg, setMsg] = useState<string | null>(null);
  const [last, setLast] = useState<number | null>(null);
  const session = useRef<string | null>(null); const watch = useRef<number | null>(null); const wanted = useRef(false);

  const halt = useCallback(async (nextState: ShareState = 'off') => {
    if (watch.current != null) { navigator.geolocation.clearWatch(watch.current); watch.current = null; }
    const s = session.current; session.current = null;
    if (s) await endSession(s).catch(() => undefined);
    setState(nextState);
  }, []);

  const begin = useCallback(async () => {
    if (!roomId || !navigator.geolocation) return;
    setState('starting'); setMsg(null);
    try {
      const id = await startSession(roomId); session.current = id;
      watch.current = navigator.geolocation.watchPosition(
        (p) => { setState('live'); setLast(Date.now()); void pushLocation(id, p.coords.latitude, p.coords.longitude, p.coords.accuracy).catch((e) => { setMsg(friendly(e)); }); },
        (err) => {
          const denied = err.code === err.PERMISSION_DENIED;
          void reportIssue(roomId, denied ? 'permission denied' : 'position unavailable').catch(() => undefined);
          void halt(denied ? 'denied' : 'unavailable'); wanted.current = false;
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    } catch (e) { setMsg(friendly(e)); setState('error'); wanted.current = false; }
  }, [roomId, halt]);

  const start = useCallback(() => { wanted.current = true; void begin(); }, [begin]);
  const stop = useCallback(() => { wanted.current = false; void halt('off'); }, [halt]);

  useEffect(() => {
    const onVis = () => { if (document.hidden) { void halt(wanted.current ? 'off' : 'off'); } else if (wanted.current && !session.current) void begin(); };
    const onHide = () => { void halt('off'); };
    document.addEventListener('visibilitychange', onVis); window.addEventListener('pagehide', onHide);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onHide); void halt('off'); };
  }, [halt, begin]);

  return { state, msg, last, start, stop, available: enabledByRoom && state !== 'unsupported' };
}
