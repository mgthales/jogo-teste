import * as THREE from 'three';

// Desenha as granadas em voo (a física roda no servidor) e o clarão das explosões.
export function createGrenades(scene) {
  const geometry = new THREE.SphereGeometry(.12, 10, 8);
  const material = new THREE.MeshLambertMaterial({ color: 0x3f4d2c });
  const blastGeometry = new THREE.SphereGeometry(1, 16, 12);
  const flying = new Map(); // id -> malha
  const blasts = [];

  function sync(list) {
    const alive = new Set(list.map((g) => g.id));
    for (const g of list) {
      let mesh = flying.get(g.id);
      if (!mesh) {
        mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(g.x, g.y, g.z);
        mesh.userData.target = new THREE.Vector3();
        scene.add(mesh);
        flying.set(g.id, mesh);
      }
      mesh.userData.target.set(g.x, g.y, g.z);
    }
    for (const [id, mesh] of flying) {
      if (alive.has(id)) continue;
      scene.remove(mesh);
      flying.delete(id);
    }
  }

  function explode(x, y, z) {
    const mesh = new THREE.Mesh(blastGeometry, new THREE.MeshBasicMaterial({
      color: 0xffa63d, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    mesh.position.set(x, y, z);
    scene.add(mesh);
    blasts.push({ mesh, age: 0 });
  }

  function removeBlast(i) {
    scene.remove(blasts[i].mesh);
    blasts[i].mesh.material.dispose();
    blasts.splice(i, 1);
  }

  function update(dt) {
    for (const mesh of flying.values()) {
      mesh.position.lerp(mesh.userData.target, Math.min(1, dt * 20));
      mesh.rotation.x += dt * 9;
    }
    for (let i = blasts.length - 1; i >= 0; i--) {
      const blast = blasts[i];
      blast.age += dt;
      const k = blast.age / .4;
      blast.mesh.scale.setScalar(.4 + 3.2 * Math.min(1, k));
      blast.mesh.material.opacity = Math.max(0, .85 * (1 - k));
      if (k >= 1) removeBlast(i);
    }
  }

  function clear() {
    sync([]);
    for (let i = blasts.length - 1; i >= 0; i--) removeBlast(i);
  }

  return { sync, explode, update, clear, positions: () => [...flying.values()].map((m) => m.position) };
}
