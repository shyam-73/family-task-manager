import L from 'leaflet';
import { useEffect, useRef } from 'react';
import type { LocationRow } from '../types';
import { ago } from '../lib/time';

/** Leaflet + OpenStreetMap tiles (free; attribution is mandatory and shown). No paid map APIs. */
export default function MapView({ rows, selected, trail }: { rows: LocationRow[]; selected: string | null; trail: [number, number][] }) {
  const el = useRef<HTMLDivElement>(null); const map = useRef<L.Map | null>(null); const layer = useRef<L.LayerGroup | null>(null);
  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { zoomControl: true }).setView([20.59, 78.96], 4);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current?.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    const m = map.current, g = layer.current; if (!m || !g) return; g.clearLayers();
    const pts: L.LatLngExpression[] = [];
    for (const r of rows) {
      if (r.lat == null || r.lng == null) continue; pts.push([r.lat, r.lng]);
      const icon = L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 17],
        html: `<div style="width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font:700 13px sans-serif;color:#fff;background:${r.is_live ? 'rgb(var(--ok))' : 'rgb(var(--mute))'};border:3px solid #fff;box-shadow:0 4px 14px rgba(0,0,0,.4)">${r.display_name.trim().charAt(0).toUpperCase().replace(/[<>&"]/g, '')}</div>` });
      const mk = L.marker([r.lat, r.lng], { icon }).addTo(g);
      const pop = document.createElement('div'); const b = document.createElement('b'); b.textContent = r.display_name; pop.append(b, document.createElement('br'),
        document.createTextNode(`${r.is_live ? 'Live now' : 'Last seen'} · ${ago(r.recorded_at)}`));
      mk.bindPopup(pop); if (selected === r.user_id) mk.openPopup();
      if (r.accuracy_m && r.accuracy_m < 2000) L.circle([r.lat, r.lng], { radius: r.accuracy_m, weight: 1, opacity: .4, fillOpacity: .08 }).addTo(g);
    }
    if (trail.length > 1) L.polyline(trail, { weight: 3, opacity: .7 }).addTo(g);
    const sel = rows.find((r) => r.user_id === selected && r.lat != null);
    if (sel) m.setView([sel.lat!, sel.lng!], Math.max(m.getZoom(), 15)); else if (pts.length) m.fitBounds(L.latLngBounds(pts as L.LatLngTuple[]), { padding: [40, 40], maxZoom: 16 });
  }, [rows, selected, trail]);
  return <div ref={el} className="h-[420px] w-full overflow-hidden rounded-2xl border border-line/50" role="application" aria-label="Map of family members who are sharing location" />;
}
