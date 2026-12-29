// Minimapa circular centrado no jogador; a frente da câmera fica para cima.
const RANGE = 30; // metros do centro até a borda
const SHOT_MS = 1500; // por quanto tempo um inimigo que atirou aparece

export function createMinimap(canvas, solids) {
  const ctx = canvas.getContext('2d');
  const shots = new Map(); // id do atirador -> { x, z, at }

  function shot({ shooter, origin: [x, , z] }) {
    shots.set(shooter, { x, z, at: performance.now() });
  }

  function dot(x, z, color, radius) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, z, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function draw({ x, z, yaw, myId, myTeam, players, grenades }) {
    if (canvas.classList.contains('hidden')) return;
    const half = canvas.width / 2;
    const scale = half / RANGE;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate(half, half);
    ctx.rotate(yaw);
    ctx.scale(scale, scale);
    ctx.translate(-x, -z);

    ctx.fillStyle = 'rgba(205,210,214,.55)';
    for (const solid of solids) {
      const geometry = solid.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      const base = solid.position.y + min.y * solid.scale.y;
      const height = (max.y - min.y) * solid.scale.y;
      if (height < .5 || base > 2) continue; // pisos e telhados não entram
      const w = (max.x - min.x) * solid.scale.x;
      const d = (max.z - min.z) * solid.scale.z;
      ctx.save();
      ctx.translate(solid.position.x, solid.position.z);
      ctx.rotate(-solid.rotation.y);
      ctx.fillRect(-w / 2, -d / 2, w, d);
      ctx.restore();
    }

    for (const g of grenades) dot(g.x, g.z, '#ffd23f', 3 / scale * 2);

    const now = performance.now();
    for (const player of players) {
      if (player.id === myId || player.dead) continue;
      if (myTeam && player.team === myTeam) dot(player.x, player.z, '#5ec8ff', 7 / scale);
      else {
        const last = shots.get(player.id);
        if (last && now - last.at < SHOT_MS) dot(last.x, last.z, '#ff4d42', 7 / scale);
      }
    }

    // você: seta fixa no centro
    ctx.setTransform(1, 0, 0, 1, half, half);
    ctx.fillStyle = '#ffe09a';
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(9, 10);
    ctx.lineTo(0, 5);
    ctx.lineTo(-9, 10);
    ctx.fill();
  }

  return { draw, shot };
}
