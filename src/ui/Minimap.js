import * as THREE from 'three';

// Galaxy top-down minimap.
// Renders a stylized disc with spiral arms, the camera position, its view
// cone, and the current orbit target. Click anywhere to fly the camera there.
// Only visible while Galaxy is the active scene.

const SIZE = 200; // CSS px — canvas is 2x for retina

export function createMinimap({ container, getActiveScene, getActiveId }) {
  const wrap = document.createElement('div');
  wrap.id = 'minimap-panel';
  wrap.className = 'panel';
  wrap.innerHTML = `
    <div class="panel-header">
      <span class="panel-title">Galaxy Viewfinder</span>
      <button class="collapse-btn" aria-label="Collapse" title="Collapse">–</button>
    </div>
    <div class="panel-body" style="padding: 10px;">
      <canvas width="${SIZE*2}" height="${SIZE*2}" style="width:${SIZE}px;height:${SIZE}px;display:block;border-radius:${SIZE/2}px;cursor:crosshair;"></canvas>
      <div class="hint" style="margin-top:8px; text-align:center;">Click to fly there</div>
    </div>`;
  container.appendChild(wrap);

  const canvas = wrap.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);

  // Collapse
  wrap.querySelector('.collapse-btn').addEventListener('click', () => {
    wrap.classList.toggle('collapsed');
  });

  canvas.addEventListener('click', e => {
    if (getActiveId() !== 'galaxy') return;
    const scene = getActiveScene();
    if (!scene?.flyTo) return;
    const R = scene.worldRadius ?? 42;
    const scale = (SIZE * 0.5 - 8) / R;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left - SIZE / 2;
    const cy = e.clientY - rect.top  - SIZE / 2;
    const worldX =  cx / scale;
    const worldZ =  cy / scale;
    if (worldX * worldX + worldZ * worldZ > R * R) return; // outside disc
    scene.flyTo(new THREE.Vector3(worldX, 0, worldZ));
  });

  function show(yes) { wrap.style.display = yes ? '' : 'none'; }

  function draw() {
    requestAnimationFrame(draw);
    if (getActiveId() !== 'galaxy' || wrap.classList.contains('collapsed')) return;
    const scene = getActiveScene();
    if (!scene?.camera || !scene?.controls) return;

    const R = scene.worldRadius ?? 42;
    const scale = (SIZE * 0.5 - 8) / R;
    const cx = SIZE / 2, cy = SIZE / 2;
    const discR = SIZE / 2 - 8;

    ctx.clearRect(0, 0, SIZE, SIZE);

    // Background disc — radial gradient matching the galaxy palette.
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, discR);
    g.addColorStop(0.00, 'rgba(190,160,255,0.55)');
    g.addColorStop(0.18, 'rgba(140,120,230,0.40)');
    g.addColorStop(0.55, 'rgba(70, 80, 160,0.18)');
    g.addColorStop(1.00, 'rgba(10, 14, 36,0.00)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, discR, 0, Math.PI * 2); ctx.fill();

    // Spiral arms (3, to match the 3-arm galaxy).
    ctx.strokeStyle = 'rgba(200,180,255,0.22)';
    ctx.lineWidth = 1;
    for (let arm = 0; arm < 3; arm++) {
      ctx.beginPath();
      const armOff = (arm * Math.PI * 2) / 3;
      for (let r = 2; r < R; r += 0.6) {
        const theta = armOff + r * 0.18;
        const x = cx + Math.cos(theta) * r * scale;
        const y = cy + Math.sin(theta) * r * scale;
        if (r === 2) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Disc outline + center crosshair.
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, discR, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy); ctx.lineTo(cx + 4, cy);
    ctx.moveTo(cx, cy - 4); ctx.lineTo(cx, cy + 4);
    ctx.stroke();

    // Camera + target in disc-space.
    const pos = scene.camera.position, tgt = scene.controls.target;
    const camX = cx + pos.x * scale, camZ = cy + pos.z * scale;
    const tgtX = cx + tgt.x * scale, tgtZ = cy + tgt.z * scale;

    // View cone (camera → target direction, fov-wide).
    const dx = tgtX - camX, dy = tgtZ - camZ;
    const len = Math.hypot(dx, dy);
    if (len > 0.1) {
      const angle = Math.atan2(dy, dx);
      const coneHalf = (scene.camera.fov * Math.PI / 180) * 0.5;
      const coneLen  = Math.min(Math.max(len * 1.3, 40), SIZE * 0.45);
      const gradCone = ctx.createLinearGradient(
        camX, camZ,
        camX + Math.cos(angle) * coneLen,
        camZ + Math.sin(angle) * coneLen,
      );
      gradCone.addColorStop(0, 'rgba(120,175,255,0.35)');
      gradCone.addColorStop(1, 'rgba(120,175,255,0.02)');
      ctx.fillStyle = gradCone;
      ctx.beginPath();
      ctx.moveTo(camX, camZ);
      ctx.lineTo(
        camX + Math.cos(angle - coneHalf) * coneLen,
        camZ + Math.sin(angle - coneHalf) * coneLen,
      );
      ctx.lineTo(
        camX + Math.cos(angle + coneHalf) * coneLen,
        camZ + Math.sin(angle + coneHalf) * coneLen,
      );
      ctx.closePath(); ctx.fill();
    }

    // Target — gold crosshair ring.
    ctx.strokeStyle = '#f5d56a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tgtX - 6, tgtZ); ctx.lineTo(tgtX + 6, tgtZ);
    ctx.moveTo(tgtX, tgtZ - 6); ctx.lineTo(tgtX, tgtZ + 6);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(tgtX, tgtZ, 4.5, 0, Math.PI * 2); ctx.stroke();

    // Camera dot — cyan filled with white rim.
    ctx.fillStyle = '#7fd8ff';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(camX, camZ, 4.5, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
  requestAnimationFrame(draw);

  return { show };
}
