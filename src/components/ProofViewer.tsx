import { useEffect, useState } from 'react';
import { friendly } from '../lib/errors';
import { photosOf, signedUrl, videoOf } from '../services/proofs';
import type { Submission } from '../types';
import { Spinner } from './ui';

/** Fetches 60-second signed URLs on demand; nothing is publicly addressable and URLs are not persisted. */
export default function ProofViewer({ sub }: { sub: Submission }) {
  const [urls, setUrls] = useState<string[]>([]); const [video, setVideo] = useState<{ url: string; dur: number } | null>(null);
  const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(true);
  useEffect(() => {
    let off = false; setLoading(true);
    (async () => {
      try {
        if (sub.proof_type === 'PHOTO') { const ph = await photosOf(sub.id); const u = await Promise.all(ph.map((p) => signedUrl(p.storage_path))); if (!off) setUrls(u); }
        else { const v = await videoOf(sub.id); if (v) { const u = await signedUrl(v.storage_path); if (!off) setVideo({ url: u, dur: v.duration_seconds }); } }
      } catch (e) { if (!off) setErr(friendly(e)); } finally { if (!off) setLoading(false); }
    })();
    return () => { off = true; };
  }, [sub.id, sub.proof_type]);
  if (loading) return <Spinner label="Opening proof securely" />;
  if (err) return <p className="text-sm text-bad">{err}</p>;
  if (sub.proof_type === 'PHOTO') return urls.length ? <div className="grid grid-cols-2 gap-2">{urls.map((u, i) => <a key={u} href={u} target="_blank" rel="noopener noreferrer"><img src={u} alt={`Proof photo ${i + 1}`} className="aspect-square w-full rounded-xl object-cover" /></a>)}</div> : <p className="text-sm text-mute">No photos stored (they may have been purged by the retention policy).</p>;
  return video ? <div><video src={video.url} controls playsInline className="aspect-video w-full rounded-xl bg-black" /><p className="mt-1 text-xs text-mute">Duration {video.dur.toFixed(1)} s</p></div> : <p className="text-sm text-mute">No video stored.</p>;
}
