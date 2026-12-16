import { useEffect, useRef, type MutableRefObject } from 'react';
import * as M from '../world/model';
import type { WorldScene, MapInfo } from '../world/scene';

const STATE_LABELS: Record<string, string> = {};

/**
 * Live top-down minimap drawn on a small canvas: water, trails, the bridge, checkpoints,
 * remaining treasures, the active challenge ring and every explorer's marker.
 * Redrawn at ~12fps directly from the 3D scene so it always matches the world.
 */
export function Minimap({
  sceneRef,
  size = 132,
}: {
  sceneRef: MutableRefObject<WorldScene | null>;
  size?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = size;
    const height = Math.round(size * 1.16);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const worldW = M.WORLD.maxX - M.WORLD.minX;
    const worldH = M.WORLD.maxZ - M.WORLD.minZ;
    const pad = 6;
    const mapX = (x: number) => pad + ((x - M.WORLD.minX) / worldW) * (width - pad * 2);
    const mapY = (z: number) => pad + ((z - M.WORLD.minZ) / worldH) * (height - pad * 2);

    let raf = 0;
    let last = 0;

    const draw = (time: number) => {
      raf = requestAnimationFrame(draw);
      if (time - last < 80) return;
      last = time;
      const scene = sceneRef.current;
      if (!scene) return;

      let info: MapInfo;
      try {
        info = scene.getMapInfo();
      } catch {
        return;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Land base.
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, 'rgba(11, 46, 30, 0.92)');
      bg.addColorStop(1, 'rgba(7, 31, 21, 0.94)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Lake.
      const lx = mapX(M.WORLD.lake.x);
      const ly = mapY(M.WORLD.lake.z);
      const lakeRx = (M.WORLD.lake.outer / worldW) * (width - pad * 2);
      const lakeRy = (M.WORLD.lake.outer / worldH) * (height - pad * 2);
      ctx.fillStyle = 'rgba(62, 160, 214, 0.72)';
      ctx.beginPath();
      ctx.ellipse(lx, ly, lakeRx, lakeRy, 0, 0, Math.PI * 2);
      ctx.fill();

      // River.
      ctx.strokeStyle = 'rgba(62, 160, 214, 0.72)';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      M.RIVER.forEach((pt, i) => {
        const px = mapX(pt.x);
        const py = mapY(pt.z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();

      // Trails.
      ctx.strokeStyle = 'rgba(214, 190, 130, 0.62)';
      ctx.lineWidth = 1.3;
      for (const trail of M.TRAILS) {
        ctx.beginPath();
        trail.forEach((pt, i) => {
          const px = mapX(pt.x);
          const py = mapY(pt.z);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
      }

      // Bridge marker.
      const bx = mapX(M.WORLD.bridge.x);
      const by = mapY(M.WORLD.bridge.z);
      ctx.fillStyle = 'rgba(160, 130, 86, 0.95)';
      ctx.fillRect(bx - 3, by - 5, 6, 10);

      // Checkpoints (visited are drawn by the scene; show only unvisited).
      ctx.fillStyle = 'rgba(134, 242, 125, 0.9)';
      for (const cp of info.checkpoints) {
        if (cp.visited) continue;
        ctx.beginPath();
        ctx.arc(mapX(cp.x), mapY(cp.z), 1.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Treasures not yet collected.
      for (const c of info.collectibles) {
        if (c.taken) continue;
        const gx = mapX(c.x);
        const gy = mapY(c.z);
        ctx.fillStyle = 'rgba(255, 215, 106, 0.95)';
        ctx.beginPath();
        ctx.arc(gx, gy, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }

      // Objective ring pulse.
      if (info.objective !== null) {
        const spot = M.CHALLENGE_SPOTS[info.objective];
        if (spot) {
          const pulse = 0.5 + 0.5 * Math.sin(time / 220);
          const ox = mapX(spot.x);
          const oy = mapY(spot.z);
          ctx.strokeStyle = `rgba(167, 255, 143, ${0.55 + 0.4 * pulse})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(ox, oy, 5 + pulse * 2.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#a7ff8f';
          ctx.beginPath();
          ctx.arc(ox, oy, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Other players.
      for (const p of info.others) {
        const px = mapX(p.x);
        const py = mapY(p.z);
        ctx.globalAlpha = p.online ? 1 : 0.4;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, 3.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Self arrow rotated by heading (0 = facing -z i.e. up on the map).
      const sx = mapX(info.self.x);
      const sy = mapY(info.self.z);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(-info.self.heading);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0a2a1c';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4, 4.5);
      ctx.lineTo(0, 2.2);
      ctx.lineTo(-4, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Compass N.
      ctx.fillStyle = 'rgba(234, 247, 239, 0.85)';
      ctx.font = '700 8px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('N', width / 2, 9);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [sceneRef, size]);

  // STATE_LABELS kept for potential zone labels; intentionally unused otherwise.
  void STATE_LABELS;

  return (
    <div className="minimap" aria-label="Minimap of the adventure world" data-testid="minimap">
      <canvas ref={canvasRef} />
    </div>
  );
}
