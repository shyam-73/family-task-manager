import { useCallback, useEffect, useRef, useState } from 'react';
import { cameraErrorOf, openCamera, stopStream, type CameraError } from '../lib/media';

/** Live camera only (getUserMedia). There is deliberately NO file picker / gallery path anywhere in the app. */
export function useCamera(audio: boolean) {
  const videoRef = useRef<HTMLVideoElement>(null); const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<CameraError | null>(null); const [ready, setReady] = useState(false);
  const start = useCallback(async () => {
    setError(null); setReady(false);
    try {
      stopStream(streamRef.current); const s = await openCamera(audio); streamRef.current = s;
      const v = videoRef.current; if (v) { v.srcObject = s; v.muted = true; await v.play().catch(() => undefined); setReady(true); }
    } catch (e) { const n = (e as { name?: string }).name; setError(n === 'InsecureContext' ? 'insecure' : n === 'NotSupported' ? 'unsupported' : cameraErrorOf(e)); }
  }, [audio]);
  const stop = useCallback(() => { stopStream(streamRef.current); streamRef.current = null; setReady(false); }, []);
  useEffect(() => () => stopStream(streamRef.current), []);
  return { videoRef, streamRef, error, ready, start, stop };
}
export const CAMERA_MESSAGES: Record<CameraError, string> = {
  denied: 'Camera permission was denied. Allow camera access for this site in your browser settings, then tap “Try again”.',
  unavailable: 'No usable camera was found, or it is being used by another app.',
  insecure: 'The camera only works on a secure (HTTPS) page.', unsupported: 'This browser does not support live camera capture.',
};
