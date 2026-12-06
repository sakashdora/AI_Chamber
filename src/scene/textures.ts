import * as THREE from 'three';
import type { SpeciesId } from '../types/chamber';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);
  ctx.fillStyle = '#151b21';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle laboratory resin floor speckle
  for (let i = 0; i < 4200; i++) {
    const x = (i * 73) % 512;
    const y = (i * 197 + Math.floor(i / 512) * 31) % 512;
    const v = 22 + (i % 12);
    ctx.fillStyle = `rgb(${v}, ${v + 5}, ${v + 9})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle architectural tile grid
  ctx.strokeStyle = 'rgba(46, 158, 107, 0.08)';
  ctx.lineWidth = 1.5;
  const step = 128;
  for (let p = 0; p <= 512; p += step) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createHepaPleatTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#e5e9ec';
  ctx.fillRect(0, 0, 256, 256);

  for (let x = 0; x < 256; x += 8) {
    const grad = ctx.createLinearGradient(x, 0, x + 8, 0);
    grad.addColorStop(0, '#9fa9b3');
    grad.addColorStop(0.42, '#f6f8fa');
    grad.addColorStop(1, '#94a0aa');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, 8, 256);
  }

  ctx.fillStyle = 'rgba(170, 182, 192, 0.72)';
  for (let y = 32; y < 256; y += 48) {
    ctx.fillRect(0, y, 256, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createInsectMeshTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(128, 128);
  ctx.fillStyle = '#1b2228';
  ctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = '#6f7c87';
  ctx.lineWidth = 2;
  for (let p = 0; p <= 128; p += 16) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(128, p);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createPerforatedSS304Texture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#c5cfd8';
  ctx.fillRect(0, 0, 256, 256);

  // Brushed stainless horizontal sheen lines
  for (let y = 0; y < 256; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(60,72,84,0.05)';
    ctx.fillRect(0, y, 256, 1);
  }

  // Uniform laminar plenum perforation grid
  ctx.fillStyle = '#313c46';
  for (let y = 12; y < 256; y += 16) {
    for (let x = 12; x < 256; x += 16) {
      ctx.beginPath();
      ctx.arc(x, y, 3.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 5);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createMagnehelicDialTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#eef2f5';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Green nominal positive-pressure band (+10 to +18 Pa)
  ctx.strokeStyle = '#2e9e6b';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(128, 128, 92, Math.PI * 1.12, Math.PI * 1.62);
  ctx.stroke();

  // Scale ticks (0 to 25 Pa)
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.8 + (i / 10) * Math.PI * 1.4;
    const x1 = 128 + Math.cos(a) * 80;
    const y1 = 128 + Math.sin(a) * 80;
    const x2 = 128 + Math.cos(a) * 98;
    const y2 = 128 + Math.sin(a) * 98;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = i % 2 === 0 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 16px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('MAGNEHELIC', 128, 96);
  ctx.font = '14px monospace';
  ctx.fillText('0 - 25 Pa', 128, 174);

  // Needle pointing around +12.5 Pa
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(128 + Math.cos(Math.PI * 1.45) * 82, 128 + Math.sin(Math.PI * 1.45) * 82);
  ctx.stroke();

  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(128, 128, 10, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates high-resolution (1024x640) 4-stage Ganoderma mycelium leather mat textures
 * + paired bump maps reflecting:
 *   0: Stage 1 - Fresh substrate with initial inoculation
 *   1: Stage 2 - Early white hyphal growth
 *   2: Stage 3 - Expanding mycelium network
 *   3: Stage 4 - Fully colonized, dense white mycelium mat
 * Plus flagged manual-inspection variant.
 */
export function createMyceliumSheetStageTextures(maxAnisotropy: number): {
  stages: THREE.CanvasTexture[];
  speciesStages: Record<SpeciesId, THREE.CanvasTexture[]>;
  bumpStages: THREE.CanvasTexture[];
  flagged: THREE.CanvasTexture;
  flaggedBump: THREE.CanvasTexture;
} {
  const W = 1024;
  const H = 640;

  // Build reusable sterilized rice straw + hardwood sawdust substrate base (color + bump)
  const [baseCanvas, baseCtx] = createCanvas(W, H);
  const [baseBumpCanvas, baseBumpCtx] = createCanvas(W, H);
  const baseRng = createRng(20261101);

  baseCtx.fillStyle = '#73562d';
  baseCtx.fillRect(0, 0, W, H);
  baseBumpCtx.fillStyle = '#484848';
  baseBumpCtx.fillRect(0, 0, W, H);

  // Dark hydrated hardwood sawdust bed variation
  for (let i = 0; i < 140; i++) {
    const cx = baseRng() * W;
    const cy = baseRng() * H;
    const r = 35 + baseRng() * 75;
    const g = baseCtx.createRadialGradient(cx, cy, 4, cx, cy, r);
    const dark = baseRng() > 0.5;
    g.addColorStop(0, dark ? 'rgba(66, 46, 20, 0.34)' : 'rgba(138, 106, 56, 0.25)');
    g.addColorStop(1, 'rgba(66, 46, 20, 0)');
    baseCtx.fillStyle = g;
    baseCtx.beginPath();
    baseCtx.arc(cx, cy, r, 0, Math.PI * 2);
    baseCtx.fill();

    const bg = baseBumpCtx.createRadialGradient(cx, cy, 4, cx, cy, r);
    bg.addColorStop(0, dark ? 'rgba(55,55,55,0.28)' : 'rgba(110,110,110,0.25)');
    bg.addColorStop(1, 'rgba(72,72,72,0)');
    baseBumpCtx.fillStyle = bg;
    baseBumpCtx.beginPath();
    baseBumpCtx.arc(cx, cy, r, 0, Math.PI * 2);
    baseBumpCtx.fill();
  }

  // Chopped golden rice straw stalks + wood fiber strands
  const strawPalette = ['#b99454', '#9e7c42', '#7d5f31', '#cbb06e', '#654b24', '#8e6d39'];
  for (let i = 0; i < 3600; i++) {
    const x1 = baseRng() * W;
    const y1 = baseRng() * H;
    const len = 14 + baseRng() * 34;
    const ang = baseRng() * Math.PI * 2;
    const bend = (baseRng() - 0.5) * 10;
    const x2 = x1 + Math.cos(ang) * len;
    const y2 = y1 + Math.sin(ang) * len;
    const mx = (x1 + x2) * 0.5 - Math.sin(ang) * bend;
    const my = (y1 + y2) * 0.5 + Math.cos(ang) * bend;

    const col = strawPalette[Math.floor(baseRng() * strawPalette.length)];
    const lw = 1.1 + baseRng() * 2.1;

    baseCtx.strokeStyle = col;
    baseCtx.lineWidth = lw;
    baseCtx.lineCap = 'round';
    baseCtx.beginPath();
    baseCtx.moveTo(x1, y1);
    baseCtx.quadraticCurveTo(mx, my, x2, y2);
    baseCtx.stroke();

    const hVal = 95 + Math.floor(baseRng() * 90);
    baseBumpCtx.strokeStyle = `rgb(${hVal},${hVal},${hVal})`;
    baseBumpCtx.lineWidth = lw * 0.9;
    baseBumpCtx.beginPath();
    baseBumpCtx.moveTo(x1, y1);
    baseBumpCtx.quadraticCurveTo(mx, my, x2, y2);
    baseBumpCtx.stroke();
  }

  // Fine hydrated sawdust particles
  for (let i = 0; i < 2400; i++) {
    const x = baseRng() * W;
    const y = baseRng() * H;
    const r = 0.9 + baseRng() * 2.2;
    baseCtx.fillStyle = baseRng() > 0.45 ? 'rgba(182, 148, 88, 0.52)' : 'rgba(62, 43, 20, 0.58)';
    baseCtx.beginPath();
    baseCtx.arc(x, y, r, 0, Math.PI * 2);
    baseCtx.fill();
  }

  // Organic colonization inoculation hubs (jittered blue-noise style distribution across tray)
  interface HubPoint {
    x: number;
    y: number;
    radiusScale: number;
    rot: number;
  }
  const hubs: HubPoint[] = [];
  const hubRng = createRng(88421);
  const cols = 9;
  const rows = 5;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cellW = W / cols;
      const cellH = H / rows;
      hubs.push({
        x: (c + 0.18 + hubRng() * 0.64) * cellW,
        y: (r + 0.18 + hubRng() * 0.64) * cellH,
        radiusScale: 0.78 + hubRng() * 0.46,
        rot: hubRng() * Math.PI * 2,
      });
    }
  }

  const paintHyphalFilamentCluster = (
    ctx: CanvasRenderingContext2D,
    bumpCtx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    maxR: number,
    branches: number,
    alpha: number,
    rng: () => number,
    lineWidthBase: number
  ) => {
    for (let b = 0; b < branches; b++) {
      const a0 = (b / branches) * Math.PI * 2 + (rng() - 0.5) * 0.45;
      const len = maxR * (0.45 + rng() * 0.65);
      const midAngle = a0 + (rng() - 0.5) * 0.55;
      const mx = cx + Math.cos(midAngle) * (len * 0.52);
      const my = cy + Math.sin(midAngle) * (len * 0.52);
      const ex = cx + Math.cos(a0 + (rng() - 0.5) * 0.3) * len;
      const ey = cy + Math.sin(a0 + (rng() - 0.5) * 0.3) * len;

      const shade = 242 + Math.floor(rng() * 13);
      ctx.strokeStyle = `rgba(${shade}, ${shade - 3}, ${shade - 9}, ${alpha * (0.45 + rng() * 0.55)})`;
      ctx.lineWidth = lineWidthBase * (0.55 + rng() * 0.9);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + (rng() - 0.5) * 6, cy + (rng() - 0.5) * 6);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();

      // Secondary fine sub-hypha fork
      if (rng() > 0.35) {
        const subLen = len * (0.28 + rng() * 0.34);
        const subAng = a0 + (rng() > 0.5 ? 0.52 : -0.52);
        ctx.strokeStyle = `rgba(255, 254, 250, ${alpha * 0.58})`;
        ctx.lineWidth = Math.max(0.6, lineWidthBase * 0.55);
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + Math.cos(subAng) * subLen, my + Math.sin(subAng) * subLen);
        ctx.stroke();
      }

      const bVal = 175 + Math.floor(rng() * 65);
      bumpCtx.strokeStyle = `rgba(${bVal},${bVal},${bVal},${alpha * 0.5})`;
      bumpCtx.lineWidth = lineWidthBase * 0.8;
      bumpCtx.beginPath();
      bumpCtx.moveTo(cx, cy);
      bumpCtx.quadraticCurveTo(mx, my, ex, ey);
      bumpCtx.stroke();
    }
  };

  const buildStagePair = (
    stageIdx: 0 | 1 | 2 | 3,
    addSuspiciousPatch: boolean,
    speciesId: SpeciesId = 'ganoderma',
    withBump = true
  ): { color: THREE.CanvasTexture; bump: THREE.CanvasTexture } => {
    const [canvas, ctx] = createCanvas(W, H);
    const [bCanvas, bCtx] = createCanvas(W, H);
    const rng = createRng(9100 + stageIdx * 733 + (speciesId === 'oyster' ? 111 : speciesId === 'trametes' ? 222 : 0));

    ctx.drawImage(baseCanvas, 0, 0);
    if (withBump) {
      bCtx.drawImage(baseBumpCanvas, 0, 0);
    }

    // Stage 1: Fresh substrate with initial inoculation spawn kernels & tiny nascent wisps
    if (stageIdx === 0) {
      hubs.forEach((hub) => {
        // Fine wispy bud halo right around spawn kernels
        const budR = 14 * hub.radiusScale;
        const g = ctx.createRadialGradient(hub.x, hub.y, 1, hub.x, hub.y, budR);
        g.addColorStop(0, 'rgba(248, 246, 238, 0.72)');
        g.addColorStop(0.5, 'rgba(242, 238, 226, 0.32)');
        g.addColorStop(1, 'rgba(242, 238, 226, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(hub.x, hub.y, budR, 0, Math.PI * 2);
        ctx.fill();

        // Inoculation grain kernels (2-4 per hub)
        const grains = 2 + Math.floor(rng() * 3);
        for (let k = 0; k < grains; k++) {
          const gx = hub.x + (rng() - 0.5) * 14;
          const gy = hub.y + (rng() - 0.5) * 14;
          const gr = 2.6 + rng() * 2.2;
          ctx.fillStyle = '#e8dfc9';
          ctx.beginPath();
          ctx.ellipse(gx, gy, gr * 1.35, gr * 0.9, rng() * Math.PI, 0, Math.PI * 2);
          ctx.fill();

          bCtx.fillStyle = 'rgb(195,195,195)';
          bCtx.beginPath();
          bCtx.arc(gx, gy, gr, 0, Math.PI * 2);
          bCtx.fill();
        }
        paintHyphalFilamentCluster(ctx, bCtx, hub.x, hub.y, 16 * hub.radiusScale, 6, 0.45, rng, 0.9);
      });
    }

    // Stage 2: Early white hyphal growth radiating outward across straw fibers
    if (stageIdx >= 1) {
      const spreadScale = stageIdx === 1 ? 1.0 : stageIdx === 2 ? 1.75 : 2.5;
      hubs.forEach((hub) => {
        const lobes = stageIdx === 1 ? 4 : 6;
        for (let l = 0; l < lobes; l++) {
          const ang = hub.rot + (l / lobes) * Math.PI * 2 + (rng() - 0.5) * 0.4;
          const dist = (6 + rng() * 16) * spreadScale;
          const lx = hub.x + Math.cos(ang) * dist;
          const ly = hub.y + Math.sin(ang) * dist;
          const lr = (22 + rng() * 26) * hub.radiusScale * spreadScale;

          const grad = ctx.createRadialGradient(lx, ly, 2, lx, ly, lr);
          const centerAlpha = stageIdx === 1 ? 0.72 : stageIdx === 2 ? 0.88 : 0.96;
          grad.addColorStop(0, `rgba(251, 250, 245, ${centerAlpha})`);
          grad.addColorStop(0.55, `rgba(241, 237, 226, ${centerAlpha * 0.68})`);
          grad.addColorStop(1, 'rgba(235, 230, 218, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(lx, ly, lr, 0, Math.PI * 2);
          ctx.fill();

          const bGrad = bCtx.createRadialGradient(lx, ly, 2, lx, ly, lr);
          bGrad.addColorStop(0, `rgba(205, 205, 205, ${centerAlpha * 0.72})`);
          bGrad.addColorStop(1, 'rgba(130, 130, 130, 0)');
          bCtx.fillStyle = bGrad;
          bCtx.beginPath();
          bCtx.arc(lx, ly, lr, 0, Math.PI * 2);
          bCtx.fill();
        }

        paintHyphalFilamentCluster(
          ctx,
          bCtx,
          hub.x,
          hub.y,
          (42 + rng() * 24) * spreadScale * hub.radiusScale,
          stageIdx === 1 ? 16 : 24,
          stageIdx === 1 ? 0.65 : 0.82,
          rng,
          stageIdx === 1 ? 1.15 : 1.4
        );
      });
    }

    // Stage 3: Expanding coalescing cottony mycelium network across tray
    if (stageIdx >= 2) {
      const patchCount = stageIdx === 2 ? 120 : 210;
      for (let i = 0; i < patchCount; i++) {
        const hub = hubs[i % hubs.length];
        const px = hub.x + (rng() - 0.5) * (stageIdx === 2 ? 140 : 210);
        const py = hub.y + (rng() - 0.5) * (stageIdx === 2 ? 115 : 175);
        const pr = (26 + rng() * 44) * (stageIdx === 2 ? 0.92 : 1.25);

        const g = ctx.createRadialGradient(px, py, 2, px, py, pr);
        g.addColorStop(0, 'rgba(252, 250, 244, 0.84)');
        g.addColorStop(0.55, 'rgba(243, 239, 229, 0.55)');
        g.addColorStop(1, 'rgba(240, 235, 222, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Stage 4: Fully colonized, dense cotton-like Ganoderma mycelium mat covering ~98% of substrate
    if (stageIdx === 3) {
      // Continuous dense cream-white base layer letting subtle organic depth show beneath
      ctx.fillStyle = 'rgba(244, 241, 234, 0.88)';
      ctx.fillRect(0, 0, W, H);
      bCtx.fillStyle = 'rgba(182, 182, 182, 0.72)';
      bCtx.fillRect(0, 0, W, H);

      // Soft pillowy cotton-like clouds for non-uniform organic surface depth
      for (let i = 0; i < 240; i++) {
        const cx = rng() * W;
        const cy = rng() * H;
        const rx = 24 + rng() * 68;
        const g = ctx.createRadialGradient(cx, cy, 3, cx, cy, rx);
        const bright = rng() > 0.25;
        g.addColorStop(
          0,
          bright ? 'rgba(255, 254, 251, 0.78)' : 'rgba(232, 226, 212, 0.42)'
        );
        g.addColorStop(
          0.6,
          bright ? 'rgba(247, 244, 237, 0.44)' : 'rgba(236, 230, 216, 0.22)'
        );
        g.addColorStop(1, 'rgba(247, 244, 237, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, rx, 0, Math.PI * 2);
        ctx.fill();

        const bg = bCtx.createRadialGradient(cx, cy, 2, cx, cy, rx);
        bg.addColorStop(0, bright ? 'rgba(242, 242, 242, 0.65)' : 'rgba(135, 135, 135, 0.4)');
        bg.addColorStop(1, 'rgba(180, 180, 180, 0)');
        bCtx.fillStyle = bg;
        bCtx.beginPath();
        bCtx.arc(cx, cy, rx, 0, Math.PI * 2);
        bCtx.fill();
      }

      // Interconnected dense fibrous hyphal cords + surface velvety fuzz across entire mat
      for (let i = 0; i < 4200; i++) {
        const x1 = rng() * W;
        const y1 = rng() * H;
        const len = 10 + rng() * 36;
        const ang = rng() * Math.PI * 2;
        const bend = (rng() - 0.5) * 14;
        const x2 = x1 + Math.cos(ang) * len;
        const y2 = y1 + Math.sin(ang) * len;
        const mx = (x1 + x2) * 0.5 - Math.sin(ang) * bend;
        const my = (y1 + y2) * 0.5 + Math.cos(ang) * bend;

        const isHighlight = rng() > 0.32;
        ctx.strokeStyle = isHighlight
          ? `rgba(255, 255, 253, ${0.22 + rng() * 0.48})`
          : `rgba(222, 215, 200, ${0.18 + rng() * 0.28})`;
        ctx.lineWidth = isHighlight ? 0.7 + rng() * 1.4 : 1.0 + rng() * 1.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(mx, my, x2, y2);
        ctx.stroke();

        const bVal = isHighlight ? 225 + Math.floor(rng() * 30) : 145 + Math.floor(rng() * 30);
        bCtx.strokeStyle = `rgba(${bVal},${bVal},${bVal},0.48)`;
        bCtx.lineWidth = 1.0 + rng() * 1.2;
        bCtx.beginPath();
        bCtx.moveTo(x1, y1);
        bCtx.quadraticCurveTo(mx, my, x2, y2);
        bCtx.stroke();
      }

      // Soft organic rim vignette where thick mycelium hugs tray stainless wall
      const edgeGrad = ctx.createRadialGradient(
        W * 0.5,
        H * 0.5,
        Math.min(W, H) * 0.34,
        W * 0.5,
        H * 0.5,
        Math.max(W, H) * 0.62
      );
      edgeGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      edgeGrad.addColorStop(
        1,
        speciesId === 'ganoderma'
          ? 'rgba(196, 152, 96, 0.36)'
          : speciesId === 'trametes'
            ? 'rgba(182, 162, 128, 0.42)'
            : 'rgba(225, 232, 236, 0.25)'
      );
      ctx.fillStyle = edgeGrad;
      ctx.fillRect(0, 0, W, H);

      if (speciesId === 'trametes') {
        // Subtle concentric growth rings characteristic of Trametes versicolor mats
        ctx.strokeStyle = 'rgba(168, 146, 114, 0.22)';
        ctx.lineWidth = 6;
        hubs.slice(0, 12).forEach((h) => {
          [28, 52, 78].forEach((r) => {
            ctx.beginPath();
            ctx.arc(h.x, h.y, r * h.radiusScale, 0, Math.PI * 2);
            ctx.stroke();
          });
        });
      }
    }

    if (speciesId === 'oyster' && stageIdx >= 1) {
      // Bright-white fast-radiating rhizomorphic strands for Pleurotus ostreatus
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = 1.1;
      hubs.forEach((h) => {
        for (let f = 0; f < 10; f++) {
          const a = (f / 10) * Math.PI * 2 + h.rot;
          const len = (24 + stageIdx * 24) * h.radiusScale;
          ctx.beginPath();
          ctx.moveTo(h.x, h.y);
          ctx.lineTo(h.x + Math.cos(a) * len, h.y + Math.sin(a) * len);
          ctx.stroke();
        }
      });
    }

    // Localized suspicious greenish patch for manual inspection visual cue (CAM-01)
    if (addSuspiciousPatch) {
      const gx = 748;
      const gy = 456;
      const grad = ctx.createRadialGradient(gx, gy, 8, gx, gy, 86);
      grad.addColorStop(0, 'rgba(46, 122, 60, 0.92)');
      grad.addColorStop(0.55, 'rgba(74, 146, 78, 0.68)');
      grad.addColorStop(1, 'rgba(74, 146, 78, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(gx, gy, 86, 0, Math.PI * 2);
      ctx.fill();
    }

    const color = new THREE.CanvasTexture(canvas);
    color.colorSpace = THREE.SRGBColorSpace;
    color.anisotropy = maxAnisotropy;

    const bump = new THREE.CanvasTexture(bCanvas);
    bump.colorSpace = THREE.NoColorSpace;
    bump.anisotropy = maxAnisotropy;

    return { color, bump };
  };

  const s1 = buildStagePair(0, false, 'ganoderma', true);
  const s2 = buildStagePair(1, false, 'ganoderma', true);
  const s3 = buildStagePair(2, false, 'ganoderma', true);
  const s4 = buildStagePair(3, false, 'ganoderma', true);
  const flaggedPair = buildStagePair(2, true, 'ganoderma', true);

  const oysterStages = ([0, 1, 2, 3] as const).map(
    (idx) => buildStagePair(idx, false, 'oyster', false).color
  );
  const trametesStages = ([0, 1, 2, 3] as const).map(
    (idx) => buildStagePair(idx, false, 'trametes', false).color
  );

  return {
    stages: [s1.color, s2.color, s3.color, s4.color],
    speciesStages: {
      ganoderma: [s1.color, s2.color, s3.color, s4.color],
      oyster: oysterStages,
      trametes: trametesStages,
    },
    bumpStages: [s1.bump, s2.bump, s3.bump, s4.bump],
    flagged: flaggedPair.color,
    flaggedBump: flaggedPair.bump,
  };
}

export function createLeatherSwatchBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 1800; i++) {
    const x = (i * 61) % 256;
    const y = (i * 109) % 256;
    const r = 1 + (i % 3);
    const v = 135 + (i % 90);
    ctx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.25)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createLeatherSwatchTexture(
  baseHex: string,
  grainHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle fibrous pebble grain (non-uniform organic mycelium texture)
  for (let i = 0; i < 1800; i++) {
    const x = (i * 61) % 256;
    const y = (i * 109) % 256;
    const r = 1 + (i % 3);
    ctx.fillStyle = grainHex;
    ctx.globalAlpha = 0.08 + (i % 5) * 0.03;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Faint underlying pressed straw-fibre impression
  ctx.strokeStyle = grainHex;
  ctx.globalAlpha = 0.09;
  ctx.lineWidth = 1;
  for (let i = 0; i < 160; i++) {
    const x = (i * 83) % 256;
    const y = (i * 47) % 256;
    const ang = ((i * 31) % 314) / 100;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * 14, y + Math.sin(ang) * 14);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createMistParticleTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(220, 244, 255, 0.72)');
  grad.addColorStop(0.45, 'rgba(180, 232, 245, 0.28)');
  grad.addColorStop(1, 'rgba(180, 232, 245, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 120);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
  grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
