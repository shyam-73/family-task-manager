import { useEffect, useRef } from 'react';

/** Subtle three.js hero: a wireframe core with orbiting "member" nodes. Lazy-loaded, paused when hidden, skipped for reduced motion / small screens. */
export default function HeroScene() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current; if (!el) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || innerWidth < 640) return;
    let raf = 0, disposed = false; let cleanup = () => undefined as void;
    void import('three').then((THREE) => {
      if (disposed) return;
      const css = getComputedStyle(document.documentElement);
      const rgb = (n: string) => new THREE.Color(`rgb(${css.getPropertyValue(n).trim().split(' ').join(',')})`);
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100); camera.position.z = 7;
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6, 1), new THREE.MeshBasicMaterial({ color: rgb('--accent'), wireframe: true, transparent: true, opacity: .55 }));
      scene.add(core);
      const nodes: { m: InstanceType<typeof THREE.Mesh>; r: number; s: number; p: number }[] = [];
      for (let i = 0; i < 6; i++) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(.16, 20, 20), new THREE.MeshBasicMaterial({ color: i % 2 ? rgb('--accent2') : rgb('--accent') }));
        scene.add(m); nodes.push({ m, r: 2.6 + (i % 3) * .5, s: .25 + i * .05, p: (i / 6) * Math.PI * 2 });
      }
      const resize = () => { const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
      el.appendChild(renderer.domElement); resize(); addEventListener('resize', resize);
      let t = 0; const tick = () => { raf = requestAnimationFrame(tick); if (document.hidden) return; t += .008;
        core.rotation.y = t * .6; core.rotation.x = t * .3; nodes.forEach((n) => { const a = t * n.s * 4 + n.p; n.m.position.set(Math.cos(a) * n.r, Math.sin(a * 1.3) * 1.1, Math.sin(a) * n.r * .6); }); renderer.render(scene, camera); };
      tick();
      cleanup = () => { cancelAnimationFrame(raf); removeEventListener('resize', resize); renderer.dispose(); scene.traverse((o) => { const m = o as InstanceType<typeof THREE.Mesh>; m.geometry?.dispose(); (m.material as { dispose?: () => void })?.dispose?.(); }); renderer.domElement.remove(); };
    });
    return () => { disposed = true; cancelAnimationFrame(raf); cleanup(); };
  }, []);
  return <div ref={host} aria-hidden="true" className="pointer-events-none absolute inset-0" />;
}
