import * as THREE from 'three';

// Efeitos de tiro: traçantes, marcas de bala nas superfícies e respingos ao acertar jogadores.

const MAX_DECALS = 80;
const DECAL_LIFE = 12; // segundos até a marca sumir
const TRACER_SPEED = 260; // metros por segundo
const TRACER_LENGTH = 2.6;

function decalTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const glow = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  glow.addColorStop(0, 'rgba(10,9,8,1)');
  glow.addColorStop(.28, 'rgba(25,22,19,.95)');
  glow.addColorStop(.45, 'rgba(45,40,34,.55)');
  glow.addColorStop(1, 'rgba(45,40,34,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  // pequenas lascas em volta do furo
  ctx.strokeStyle = 'rgba(20,18,15,.6)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 7; i++) {
    const a = Math.random() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(32 + Math.cos(a) * 6, 32 + Math.sin(a) * 6);
    ctx.lineTo(32 + Math.cos(a) * (12 + Math.random() * 10), 32 + Math.sin(a) * (12 + Math.random() * 10));
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createEffects(scene, solids, camera) {
  const decalGeometry = new THREE.PlaneGeometry(.16, .16);
  const decalMaterial = new THREE.MeshBasicMaterial({
    map: decalTexture(), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4
  });
  const tracerGeometry = new THREE.BoxGeometry(.018, .018, 1);
  tracerGeometry.translate(0, 0, -.5); // a ponta fica na frente
  const tracerMaterial = new THREE.MeshBasicMaterial({
    color: 0xffd27a, transparent: true, opacity: .85, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const sparkGeometry = new THREE.BoxGeometry(.03, .03, .03);
  const dustMaterial = new THREE.MeshBasicMaterial({ color: 0xb9ad92, transparent: true });
  const bloodMaterial = new THREE.MeshBasicMaterial({ color: 0x9e1b14, transparent: true });

  const decals = [];
  const tracers = [];
  const particles = [];
  const raycaster = new THREE.Raycaster();
  const up = new THREE.Vector3(0, 0, 1);
  const segment = new THREE.Line3();
  const closest = new THREE.Vector3();
  const headPoint = new THREE.Vector3();

  function tracer(start, end, own = false) {
    const length = start.distanceTo(end);
    if (length < 1.5) return;
    const mesh = new THREE.Mesh(tracerGeometry, tracerMaterial);
    mesh.position.copy(start);
    mesh.lookAt(end);
    mesh.rotateY(Math.PI); // lookAt aponta -z para trás em malhas comuns
    scene.add(mesh);
    mesh.visible = own;
    tracers.push({ mesh, own, start: start.clone(), dir: end.clone().sub(start).normalize(), length, travelled: 0 });
  }

  function burst(point, normal, material, count, speed) {
    if (point.distanceTo(camera.position) < 1.3) return; // tiro em você: não suja a tela
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(sparkGeometry, material);
      mesh.position.copy(point);
      const velocity = new THREE.Vector3(Math.random() - .5, Math.random() - .3, Math.random() - .5)
        .multiplyScalar(speed).addScaledVector(normal, speed * .8);
      scene.add(mesh);
      particles.push({ mesh, velocity, life: .35 + Math.random() * .2, age: 0 });
    }
  }

  function impact(point, normal) {
    const mesh = new THREE.Mesh(decalGeometry, decalMaterial.clone());
    mesh.position.copy(point).addScaledVector(normal, .004);
    mesh.quaternion.setFromUnitVectors(up, normal);
    mesh.rotateZ(Math.random() * Math.PI * 2);
    mesh.scale.setScalar(.8 + Math.random() * .4);
    scene.add(mesh);
    decals.push({ mesh, age: 0 });
    if (decals.length > MAX_DECALS) {
      const old = decals.shift();
      scene.remove(old.mesh);
      old.mesh.material.dispose();
    }
    burst(point, normal, dustMaterial, 5, 1.6);
  }

  function blood(point, direction) {
    burst(point, direction.clone().negate(), bloodMaterial, 7, 1.8);
  }

  // Onde um raio bate numa parede, bloco ou no chão (até max metros)
  function surface(origin, dir, max) {
    raycaster.set(origin, dir);
    raycaster.far = max;
    const [hit] = raycaster.intersectObjects(solids, false);
    let best = hit ? { point: hit.point, normal: hit.face.normal.clone().transformDirection(hit.object.matrixWorld), distance: hit.distance } : null;
    if (dir.y < -1e-4) {
      const t = -origin.y / dir.y;
      if (t <= max && (!best || t < best.distance)) {
        best = { point: origin.clone().addScaledVector(dir, t), normal: new THREE.Vector3(0, 1, 0), distance: t };
      }
    }
    return best;
  }

  function update(dt) {
    for (let i = tracers.length - 1; i >= 0; i--) {
      const t = tracers[i];
      t.travelled += TRACER_SPEED * dt;
      const head = Math.min(t.travelled, t.length);
      const tail = Math.min(t.length, Math.max(0, t.travelled - TRACER_LENGTH));
      t.mesh.position.copy(t.start).addScaledVector(t.dir, tail);
      t.mesh.scale.z = Math.max(.01, head - tail);
      // Perto da câmera o traçante viraria uma faixa enorme: some nesse trecho
      segment.set(t.mesh.position, headPoint.copy(t.start).addScaledVector(t.dir, head));
      segment.closestPointToPoint(camera.position, true, closest);
      t.mesh.visible = t.own || closest.distanceTo(camera.position) > 1.4;
      if (tail >= t.length) {
        scene.remove(t.mesh);
        tracers.splice(i, 1);
      }
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      p.velocity.y -= 9 * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      p.mesh.scale.setScalar(Math.max(.01, 1 - p.age / p.life));
      if (p.age >= p.life) {
        scene.remove(p.mesh);
        particles.splice(i, 1);
      }
    }
    for (let i = decals.length - 1; i >= 0; i--) {
      const d = decals[i];
      d.age += dt;
      if (d.age > DECAL_LIFE - 2) d.mesh.material.opacity = Math.max(0, (DECAL_LIFE - d.age) / 2);
      if (d.age >= DECAL_LIFE) {
        scene.remove(d.mesh);
        d.mesh.material.dispose();
        decals.splice(i, 1);
      }
    }
  }

  // Limpa tudo (novo round)
  function clear() {
    for (const list of [decals, tracers, particles]) {
      for (const item of list) scene.remove(item.mesh);
      list.length = 0;
    }
  }

  return { tracer, impact, blood, surface, update, clear };
}
