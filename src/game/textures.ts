import * as THREE from 'three';

export interface ProceduralTextureSet {
  concreteAlbedo: THREE.CanvasTexture;
  concreteNormal: THREE.DataTexture;
  steelAlbedo: THREE.CanvasTexture;
  hazardAlbedo: THREE.CanvasTexture;
  grateAlbedo: THREE.CanvasTexture;
  barkAlbedo: THREE.CanvasTexture;
  barkNormal: THREE.DataTexture;
  foliageCard: THREE.CanvasTexture;
  grassBlade: THREE.CanvasTexture;
  asphaltAlbedo: THREE.CanvasTexture;
  terrainDetail: THREE.CanvasTexture;
  waterNormal: THREE.DataTexture;
  consoleScreen: THREE.CanvasTexture;
  bunkerMapScreen: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  smokePuff: THREE.CanvasTexture;
  keypadNote: THREE.CanvasTexture;
  updateKeypadNote: (code: string | null) => void;
  generatorScreen: THREE.CanvasTexture;
  missileTerminalScreen: THREE.CanvasTexture;
  fuelGeneratorScreen: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureColorTex(
  tex: THREE.CanvasTexture,
  maxAniso: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function buildNormalMapFromHeight(
  heightFn: (x: number, y: number) => number,
  size: number,
  strength = 2.0,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      heights[y * size + x] = heightFn(x / size, y / size);
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;

      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;

      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  const rand = seededRand(90421);

  // 1. Weathered Reinforced Concrete
  const [concC, concCtx] = makeCanvas(512, 512);
  concCtx.fillStyle = '#73787b';
  concCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 92 + Math.floor(rand() * 48);
    concCtx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 3}, 0.16)`;
    concCtx.fillRect(x, y, 2 + rand() * 4, 2 + rand() * 4);
  }
  // Formwork panel seams & tie holes
  concCtx.strokeStyle = 'rgba(35, 38, 42, 0.45)';
  concCtx.lineWidth = 2;
  for (let y = 0; y < 512; y += 128) {
    concCtx.beginPath();
    concCtx.moveTo(0, y);
    concCtx.lineTo(512, y);
    concCtx.stroke();
  }
  for (let x = 0; x < 512; x += 256) {
    concCtx.beginPath();
    concCtx.moveTo(x, 0);
    concCtx.lineTo(x, 512);
    concCtx.stroke();
  }
  for (let y = 64; y < 512; y += 128) {
    for (let x = 64; x < 512; x += 128) {
      concCtx.fillStyle = 'rgba(28, 30, 32, 0.55)';
      concCtx.beginPath();
      concCtx.arc(x, y, 4, 0, Math.PI * 2);
      concCtx.fill();
    }
  }
  const concreteAlbedo = configureColorTex(new THREE.CanvasTexture(concC), maxAniso, 2, 2);

  const concreteNormal = buildNormalMapFromHeight((u, v) => {
    const seamY = Math.abs((v * 4) % 1 - 0.5) > 0.48 ? -0.35 : 0;
    const grain =
      Math.sin(u * 90) * Math.cos(v * 90) * 0.08 +
      Math.sin(u * 210 + v * 170) * 0.05;
    return seamY + grain;
  }, 256, 2.2);
  concreteNormal.repeat.set(2, 2);

  // 2. Brushed Gunmetal Steel
  const [steelC, steelCtx] = makeCanvas(512, 512);
  steelCtx.fillStyle = '#4e565e';
  steelCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 2) {
    const lum = 65 + Math.floor(rand() * 34);
    steelCtx.fillStyle = `rgba(${lum}, ${lum + 6}, ${lum + 12}, 0.25)`;
    steelCtx.fillRect(0, y, 512, 1.5);
  }
  // Rivets & plate seams
  steelCtx.strokeStyle = 'rgba(20, 24, 28, 0.5)';
  steelCtx.lineWidth = 2;
  steelCtx.strokeRect(4, 4, 504, 504);
  steelCtx.beginPath();
  steelCtx.moveTo(256, 0);
  steelCtx.lineTo(256, 512);
  steelCtx.stroke();
  for (let i = 24; i < 512; i += 64) {
    for (const rx of [16, 240, 272, 496]) {
      steelCtx.fillStyle = '#2c333a';
      steelCtx.beginPath();
      steelCtx.arc(rx, i, 3.5, 0, Math.PI * 2);
      steelCtx.fill();
    }
  }
  const steelAlbedo = configureColorTex(new THREE.CanvasTexture(steelC), maxAniso, 1, 1);

  // 3. Industrial Hazard Chevron Stripes
  const [hazC, hazCtx] = makeCanvas(256, 256);
  hazCtx.fillStyle = '#d99b16';
  hazCtx.fillRect(0, 0, 256, 256);
  hazCtx.fillStyle = '#181a1d';
  for (let i = -256; i < 512; i += 64) {
    hazCtx.beginPath();
    hazCtx.moveTo(i, 0);
    hazCtx.lineTo(i + 32, 0);
    hazCtx.lineTo(i - 224, 256);
    hazCtx.lineTo(i - 256, 256);
    hazCtx.closePath();
    hazCtx.fill();
  }
  // Scuff weathering
  for (let i = 0; i < 1200; i++) {
    hazCtx.fillStyle = `rgba(40,40,40,${rand() * 0.2})`;
    hazCtx.fillRect(rand() * 256, rand() * 256, 4, 2);
  }
  const hazardAlbedo = configureColorTex(new THREE.CanvasTexture(hazC), maxAniso, 4, 1);

  // 4. Steel Diamond Floor Grating
  const [grateC, grateCtx] = makeCanvas(256, 256);
  grateCtx.fillStyle = '#252a30';
  grateCtx.fillRect(0, 0, 256, 256);
  grateCtx.strokeStyle = '#4f5862';
  grateCtx.lineWidth = 3;
  for (let y = 0; y <= 256; y += 32) {
    for (let x = 0; x <= 256; x += 32) {
      grateCtx.beginPath();
      grateCtx.moveTo(x - 10, y - 4);
      grateCtx.lineTo(x + 10, y + 4);
      grateCtx.stroke();
      grateCtx.beginPath();
      grateCtx.moveTo(x + 6, y + 12);
      grateCtx.lineTo(x + 26, y + 20);
      grateCtx.stroke();
    }
  }
  const grateAlbedo = configureColorTex(new THREE.CanvasTexture(grateC), maxAniso, 6, 6);

  // 5. Pine Bark Albedo + Normal
  const [barkC, barkCtx] = makeCanvas(256, 512);
  barkCtx.fillStyle = '#3f2c1f';
  barkCtx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 900; i++) {
    const x = rand() * 256;
    const y = rand() * 512;
    const w = 3 + rand() * 10;
    const h = 24 + rand() * 65;
    const tone = rand();
    barkCtx.fillStyle =
      tone < 0.35
        ? 'rgba(30, 20, 14, 0.7)'
        : tone < 0.75
          ? 'rgba(84, 58, 38, 0.5)'
          : 'rgba(105, 78, 55, 0.35)';
    barkCtx.fillRect(x, y, w, h);
  }
  const barkAlbedo = configureColorTex(new THREE.CanvasTexture(barkC), maxAniso, 1, 2);

  const barkNormal = buildNormalMapFromHeight((u, v) => {
    return (
      Math.sin(u * 42 + Math.sin(v * 14) * 1.4) * 0.4 +
      Math.sin(u * 120 + v * 35) * 0.2
    );
  }, 256, 3.0);
  barkNormal.repeat.set(1, 2);

  // 6. Pine Needle Bough Texture (for foliage card / cluster detail)
  const [folC, folCtx] = makeCanvas(256, 256);
  folCtx.clearRect(0, 0, 256, 256);
  folCtx.fillStyle = '#1f3b21';
  folCtx.beginPath();
  folCtx.arc(128, 128, 108, 0, Math.PI * 2);
  folCtx.fill();
  for (let i = 0; i < 650; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = rand() * 105;
    const cx = 128 + Math.cos(ang) * dist;
    const cy = 128 + Math.sin(ang) * dist;
    folCtx.strokeStyle =
      rand() > 0.45 ? 'rgba(54, 92, 46, 0.9)' : 'rgba(22, 48, 24, 0.95)';
    folCtx.lineWidth = 2;
    folCtx.beginPath();
    folCtx.moveTo(cx, cy);
    folCtx.lineTo(cx + Math.cos(ang) * 18, cy + Math.sin(ang) * 18);
    folCtx.stroke();
  }
  const foliageCard = new THREE.CanvasTexture(folC);
  foliageCard.colorSpace = THREE.SRGBColorSpace;
  foliageCard.anisotropy = maxAniso;
  foliageCard.needsUpdate = true;

  // 7. Grass Blade Alpha/Color Texture
  const [grassC, grassCtx] = makeCanvas(128, 256);
  const gGrad = grassCtx.createLinearGradient(0, 256, 0, 0);
  gGrad.addColorStop(0, '#233b19');
  gGrad.addColorStop(0.55, '#416927');
  gGrad.addColorStop(1, '#719b41');
  grassCtx.fillStyle = gGrad;
  grassCtx.fillRect(0, 0, 128, 256);
  for (let x = 0; x < 128; x += 4) {
    grassCtx.fillStyle = `rgba(255,255,255,${rand() * 0.08})`;
    grassCtx.fillRect(x, 0, 1, 256);
  }
  const grassBlade = new THREE.CanvasTexture(grassC);
  grassBlade.colorSpace = THREE.SRGBColorSpace;
  grassBlade.anisotropy = maxAniso;
  grassBlade.needsUpdate = true;

  // 8. Asphalt & Gravel Access Road
  const [aspC, aspCtx] = makeCanvas(512, 512);
  aspCtx.fillStyle = '#33363b';
  aspCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18000; i++) {
    const shade = 34 + Math.floor(rand() * 44);
    aspCtx.fillStyle = `rgba(${shade}, ${shade + 2}, ${shade + 4}, 0.35)`;
    aspCtx.fillRect(rand() * 512, rand() * 512, 2, 2);
  }
  const asphaltAlbedo = configureColorTex(new THREE.CanvasTexture(aspC), maxAniso, 10, 10);

  // 9. Terrain Detail Micro-Texture (soil/turf/rock variation)
  const [terC, terCtx] = makeCanvas(512, 512);
  terCtx.fillStyle = '#7e8378';
  terCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 20000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 90 + Math.floor(rand() * 75);
    terCtx.fillStyle = `rgba(${v}, ${v + 4}, ${v - 4}, 0.25)`;
    terCtx.fillRect(x, y, 3, 3);
  }
  const terrainDetail = configureColorTex(new THREE.CanvasTexture(terC), maxAniso, 36, 36);

  // 10. Animated Water Wave Normal Map
  const waterNormal = buildNormalMapFromHeight((u, v) => {
    const tau = Math.PI * 2;
    return (
      Math.sin(u * tau * 3 + v * tau * 2) * 0.35 +
      Math.cos(u * tau * 5 - v * tau * 4) * 0.22 +
      Math.sin(u * tau * 9 + v * tau * 7) * 0.12
    );
  }, 256, 2.4);
  waterNormal.repeat.set(16, 16);

  // 11. Bunker Tactical Console CRT Screen
  const [crtC, crtCtx] = makeCanvas(512, 256);
  crtCtx.fillStyle = '#07131a';
  crtCtx.fillRect(0, 0, 512, 256);
  crtCtx.strokeStyle = 'rgba(16, 185, 129, 0.25)';
  crtCtx.lineWidth = 1;
  for (let x = 0; x < 512; x += 32) {
    crtCtx.beginPath();
    crtCtx.moveTo(x, 0);
    crtCtx.lineTo(x, 256);
    crtCtx.stroke();
  }
  for (let y = 0; y < 256; y += 32) {
    crtCtx.beginPath();
    crtCtx.moveTo(0, y);
    crtCtx.lineTo(512, y);
    crtCtx.stroke();
  }
  crtCtx.strokeStyle = '#34d399';
  crtCtx.lineWidth = 2;
  crtCtx.beginPath();
  crtCtx.arc(160, 128, 76, 0, Math.PI * 2);
  crtCtx.stroke();
  crtCtx.beginPath();
  crtCtx.arc(160, 128, 42, 0, Math.PI * 2);
  crtCtx.stroke();
  crtCtx.fillStyle = '#f59e0b';
  crtCtx.font = 'bold 20px monospace';
  crtCtx.fillText('STRATEGIC LAUNCH TERMINAL', 255, 54);
  crtCtx.fillStyle = '#34d399';
  crtCtx.font = '15px monospace';
  crtCtx.fillText('ICBM SILO PAD-01: READY', 255, 92);
  crtCtx.fillText('WARHEAD: THERMONUCLEAR', 255, 120);
  crtCtx.fillText('KEY INTERLOCK: REQUIRED', 255, 148);
  crtCtx.fillStyle = '#ef4444';
  crtCtx.fillRect(255, 174, 215, 38);
  crtCtx.fillStyle = '#ffffff';
  crtCtx.font = 'bold 16px monospace';
  crtCtx.fillText('PRESS [E] TO OPERATE', 268, 198);
  const consoleScreen = new THREE.CanvasTexture(crtC);
  consoleScreen.colorSpace = THREE.SRGBColorSpace;
  consoleScreen.anisotropy = maxAniso;
  consoleScreen.needsUpdate = true;

  // 12. Bunker Wall Tactical Map Screen
  const [mapC, mapCtx] = makeCanvas(512, 256);
  mapCtx.fillStyle = '#09121a';
  mapCtx.fillRect(0, 0, 512, 256);
  mapCtx.strokeStyle = 'rgba(56, 189, 248, 0.2)';
  for (let r = 30; r < 180; r += 35) {
    mapCtx.beginPath();
    mapCtx.arc(256, 128, r, 0, Math.PI * 2);
    mapCtx.stroke();
  }
  mapCtx.strokeStyle = '#38bdf8';
  mapCtx.lineWidth = 2;
  mapCtx.beginPath();
  mapCtx.moveTo(40, 170);
  mapCtx.quadraticCurveTo(256, 20, 470, 160);
  mapCtx.stroke();
  mapCtx.fillStyle = '#e2e8f0';
  mapCtx.font = 'bold 16px monospace';
  mapCtx.fillText('SECTOR 07 // BALLISTIC TRAJECTORY', 24, 34);
  const bunkerMapScreen = new THREE.CanvasTexture(mapC);
  bunkerMapScreen.colorSpace = THREE.SRGBColorSpace;
  bunkerMapScreen.anisotropy = maxAniso;
  bunkerMapScreen.needsUpdate = true;

  // 13. Soft Contact Shadow Radial Plane
  const [shadC, shadCtx] = makeCanvas(128, 128);
  const sGrad = shadCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  sGrad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  sGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  sGrad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  shadCtx.fillStyle = sGrad;
  shadCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shadC);
  contactShadow.needsUpdate = true;

  // 14. Soft Volumetric Smoke Puff Sprite
  const [smkC, smkCtx] = makeCanvas(128, 128);
  const smkGrad = smkCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
  smkGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  smkGrad.addColorStop(0.45, 'rgba(225, 225, 225, 0.55)');
  smkGrad.addColorStop(1, 'rgba(180, 180, 180, 0)');
  smkCtx.fillStyle = smkGrad;
  smkCtx.fillRect(0, 0, 128, 128);
  const smokePuff = new THREE.CanvasTexture(smkC);
  smokePuff.colorSpace = THREE.SRGBColorSpace;
  smokePuff.needsUpdate = true;

  // 15. Dynamic Bunker Wall Sticky Note (displays entered 4-digit password)
  const [noteC, noteCtx] = makeCanvas(256, 256);
  const keypadNote = new THREE.CanvasTexture(noteC);
  keypadNote.colorSpace = THREE.SRGBColorSpace;
  keypadNote.anisotropy = maxAniso;

  const updateKeypadNote = (code: string | null) => {
    // Aged yellow-kraft paper background
    noteCtx.fillStyle = '#f2dc79';
    noteCtx.fillRect(0, 0, 256, 256);
    // Tape strip at top
    noteCtx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    noteCtx.fillRect(72, 6, 112, 24);
    // Subtle paper grain border
    noteCtx.strokeStyle = 'rgba(120, 90, 20, 0.35)';
    noteCtx.lineWidth = 4;
    noteCtx.strokeRect(4, 4, 248, 248);

    noteCtx.fillStyle = '#1e293b';
    noteCtx.textAlign = 'center';
    noteCtx.font = 'bold 24px monospace';
    noteCtx.fillText('BUNKER ACCESS', 128, 66);

    noteCtx.strokeStyle = 'rgba(30, 41, 59, 0.35)';
    noteCtx.lineWidth = 2;
    noteCtx.beginPath();
    noteCtx.moveTo(28, 80);
    noteCtx.lineTo(228, 80);
    noteCtx.stroke();

    if (code) {
      noteCtx.fillStyle = '#334155';
      noteCtx.font = 'bold 18px sans-serif';
      noteCtx.fillText('SAVED CODE:', 128, 116);
      noteCtx.fillStyle = '#b91c1c';
      noteCtx.font = 'bold 58px monospace';
      noteCtx.fillText(code, 128, 182);
      noteCtx.fillStyle = '#475569';
      noteCtx.font = 'bold 14px sans-serif';
      noteCtx.fillText('DO NOT SHARE', 128, 224);
    } else {
      noteCtx.fillStyle = '#334155';
      noteCtx.font = 'bold 18px sans-serif';
      noteCtx.fillText('NO CODE SET', 128, 118);
      noteCtx.fillStyle = '#0f172a';
      noteCtx.font = 'bold 46px monospace';
      noteCtx.fillText('_ _ _ _', 128, 174);
      noteCtx.fillStyle = '#475569';
      noteCtx.font = 'bold 14px sans-serif';
      noteCtx.fillText('1ST ENTRY SETS PIN', 128, 220);
    }
    noteCtx.textAlign = 'left';
    keypadNote.needsUpdate = true;
  };
  updateKeypadNote(null);

  // 16. Uranium Generator Terminal Screen
  const [genC, genCtx] = makeCanvas(256, 160);
  genCtx.fillStyle = '#061712';
  genCtx.fillRect(0, 0, 256, 160);
  genCtx.strokeStyle = '#10b981';
  genCtx.lineWidth = 3;
  genCtx.strokeRect(6, 6, 244, 148);
  genCtx.fillStyle = '#34d399';
  genCtx.font = 'bold 18px monospace';
  genCtx.fillText('U-235 REFINERY', 20, 38);
  genCtx.fillStyle = '#a7f3d0';
  genCtx.font = '14px monospace';
  genCtx.fillText('CENTRIFUGE: ACTIVE', 20, 70);
  genCtx.fillText('SELL ORE FOR CASH', 20, 96);
  genCtx.fillStyle = '#f59e0b';
  genCtx.fillRect(20, 112, 216, 28);
  genCtx.fillStyle = '#0f172a';
  genCtx.font = 'bold 14px monospace';
  genCtx.fillText('PRESS [E] TO TRADE', 34, 131);
  const generatorScreen = new THREE.CanvasTexture(genC);
  generatorScreen.colorSpace = THREE.SRGBColorSpace;
  generatorScreen.anisotropy = maxAniso;
  generatorScreen.needsUpdate = true;

  // 17. Bunker-Side Missile Selector Terminal Screen
  const [mtC, mtCtx] = makeCanvas(256, 192);
  mtCtx.fillStyle = '#09111a';
  mtCtx.fillRect(0, 0, 256, 192);
  mtCtx.strokeStyle = '#38bdf8';
  mtCtx.lineWidth = 3;
  mtCtx.strokeRect(6, 6, 244, 180);
  mtCtx.fillStyle = '#38bdf8';
  mtCtx.font = 'bold 17px monospace';
  mtCtx.fillText('PAD-01 WARHEAD', 22, 38);
  mtCtx.fillText('SELECTOR', 22, 58);
  mtCtx.fillStyle = '#cbd5e1';
  mtCtx.font = '13px monospace';
  mtCtx.fillText('CHOOSE MISSILE TYPE', 22, 92);
  mtCtx.fillText('CHECK FUEL & YIELD', 22, 114);
  mtCtx.fillStyle = '#f59e0b';
  mtCtx.fillRect(22, 134, 212, 34);
  mtCtx.fillStyle = '#0f172a';
  mtCtx.font = 'bold 14px monospace';
  mtCtx.fillText('PRESS [E] TO SELECT', 38, 156);
  const missileTerminalScreen = new THREE.CanvasTexture(mtC);
  missileTerminalScreen.colorSpace = THREE.SRGBColorSpace;
  missileTerminalScreen.anisotropy = maxAniso;
  missileTerminalScreen.needsUpdate = true;

  // 18. Fuel Generator Pump Terminal Screen
  const [fgC, fgCtx] = makeCanvas(256, 160);
  fgCtx.fillStyle = '#171005';
  fgCtx.fillRect(0, 0, 256, 160);
  fgCtx.strokeStyle = '#f59e0b';
  fgCtx.lineWidth = 3;
  fgCtx.strokeRect(6, 6, 244, 148);
  fgCtx.fillStyle = '#fbbf24';
  fgCtx.font = 'bold 18px monospace';
  fgCtx.fillText('RP-1 FUEL PLANT', 20, 38);
  fgCtx.fillStyle = '#fde68a';
  fgCtx.font = '14px monospace';
  fgCtx.fillText('SYNTHESIS: ONLINE', 20, 70);
  fgCtx.fillText('PUMP FUEL TO SILO', 20, 96);
  fgCtx.fillStyle = '#38bdf8';
  fgCtx.fillRect(20, 112, 216, 28);
  fgCtx.fillStyle = '#0f172a';
  fgCtx.font = 'bold 14px monospace';
  fgCtx.fillText('PRESS [E] TO REFUEL', 30, 131);
  const fuelGeneratorScreen = new THREE.CanvasTexture(fgC);
  fuelGeneratorScreen.colorSpace = THREE.SRGBColorSpace;
  fuelGeneratorScreen.anisotropy = maxAniso;
  fuelGeneratorScreen.needsUpdate = true;

  return {
    concreteAlbedo,
    concreteNormal,
    steelAlbedo,
    hazardAlbedo,
    grateAlbedo,
    barkAlbedo,
    barkNormal,
    foliageCard,
    grassBlade,
    asphaltAlbedo,
    terrainDetail,
    waterNormal,
    consoleScreen,
    bunkerMapScreen,
    contactShadow,
    smokePuff,
    keypadNote,
    updateKeypadNote,
    generatorScreen,
    missileTerminalScreen,
    fuelGeneratorScreen,
    dispose: () => {
      concreteAlbedo.dispose();
      concreteNormal.dispose();
      steelAlbedo.dispose();
      hazardAlbedo.dispose();
      grateAlbedo.dispose();
      barkAlbedo.dispose();
      barkNormal.dispose();
      foliageCard.dispose();
      grassBlade.dispose();
      asphaltAlbedo.dispose();
      terrainDetail.dispose();
      waterNormal.dispose();
      consoleScreen.dispose();
      bunkerMapScreen.dispose();
      contactShadow.dispose();
      smokePuff.dispose();
      keypadNote.dispose();
      generatorScreen.dispose();
      missileTerminalScreen.dispose();
      fuelGeneratorScreen.dispose();
    },
  };
}
