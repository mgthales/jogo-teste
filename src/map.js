import * as THREE from 'three';
import { MAPS, WALLS } from './mapdata.js';

// Texturas desenhadas em canvas: não precisam de arquivos externos
function texture(base, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 128);
  draw(ctx);
  // granulado
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = Math.random() < .5 ? 'rgba(0,0,0,.09)' : 'rgba(255,255,255,.07)';
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  const result = new THREE.CanvasTexture(canvas);
  result.wrapS = result.wrapT = THREE.RepeatWrapping;
  result.colorSpace = THREE.SRGBColorSpace;
  result.anisotropy = 4;
  return result;
}

function rect(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function bricks(ctx) {
  for (let row = 0; row < 4; row++) {
    rect(ctx, '#b7ab98', 0, row * 32, 128, 3);
    for (let x = (row % 2) * 32; x < 128; x += 64) rect(ctx, '#b7ab98', x, row * 32, 3, 32);
  }
}

function concrete(ctx) {
  rect(ctx, 'rgba(0,0,0,.28)', 0, 0, 128, 2);
  rect(ctx, 'rgba(0,0,0,.28)', 0, 0, 2, 128);
  for (const x of [14, 112]) for (const y of [14, 112]) rect(ctx, 'rgba(0,0,0,.25)', x, y, 4, 4);
}

function crate(ctx) {
  for (let y = 26; y < 120; y += 25) rect(ctx, '#6d4b26', 0, y, 128, 2);
  ctx.strokeStyle = '#805a30';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(8, 120);
  ctx.lineTo(120, 8);
  ctx.stroke();
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 114, 114);
  for (const x of [5, 119]) for (const y of [5, 119]) rect(ctx, '#2e2a24', x, y, 4, 4);
}

function container(ctx) {
  for (let x = 0; x < 128; x += 16) {
    rect(ctx, 'rgba(0,0,0,.28)', x, 0, 5, 128);
    rect(ctx, 'rgba(255,255,255,.14)', x + 8, 0, 3, 128);
  }
  rect(ctx, 'rgba(0,0,0,.4)', 0, 0, 128, 6);
  rect(ctx, 'rgba(0,0,0,.4)', 0, 122, 128, 6);
}

function barrier(ctx) {
  for (let x = -128; x < 128; x += 48) {
    ctx.fillStyle = '#2c2c28';
    ctx.beginPath();
    ctx.moveTo(x, 40);
    ctx.lineTo(x + 24, 40);
    ctx.lineTo(x + 64, 0);
    ctx.lineTo(x + 40, 0);
    ctx.fill();
  }
}

function ground(ctx) {
  for (let i = 0; i < 90; i++) rect(ctx, 'rgba(60,52,40,.18)', Math.random() * 124, Math.random() * 124, 4, 3);
}

function metal(ctx) {
  for (let x = 0; x < 128; x += 12) {
    rect(ctx, 'rgba(0,0,0,.24)', x, 0, 3, 128);
    rect(ctx, 'rgba(255,255,255,.12)', x + 4, 0, 2, 128);
  }
  rect(ctx, 'rgba(0,0,0,.35)', 0, 8, 128, 4);
  rect(ctx, 'rgba(0,0,0,.35)', 0, 116, 128, 4);
}

function warehouse(ctx) {
  for (let y = 0; y < 128; y += 32) {
    rect(ctx, '#424b4d', 0, y, 128, 4);
    rect(ctx, 'rgba(0,0,0,.25)', 0, y + 27, 128, 5);
  }
  for (let x = 8; x < 128; x += 30) {
    rect(ctx, '#667174', x, 4, 5, 120);
    rect(ctx, 'rgba(0,0,0,.3)', x + 5, 4, 2, 120);
  }
  rect(ctx, '#b28b43', 0, 0, 128, 7);
}

function warning(ctx) {
  rect(ctx, '#242727', 0, 0, 128, 128);
  ctx.save();
  ctx.translate(0, 0);
  ctx.strokeStyle = '#e0b52f';
  ctx.lineWidth = 18;
  for (let x = -128; x < 256; x += 42) {
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.lineTo(x + 128, 0);
    ctx.stroke();
  }
  ctx.restore();
}

// tipo: [cor, desenho, metros cobertos por uma repetição (0 = uma vez por face)]
const styles = {
  brick: ['#96533d', bricks, 1.6],
  concrete: ['#8d8c83', concrete, 2.5],
  crate: ['#a8793f', crate, 0],
  containerRed: ['#8f3b32', container, 2.4],
  containerBlue: ['#35607f', container, 2.4],
  containerGreen: ['#4d6b47', container, 2.4],
  barrier: ['#c7a438', barrier, 1.05],
  sandstone: ['#c29a62', bricks, 2],
  stone: ['#8f8676', bricks, .9],
  sandbag: ['#9c8a5c', bricks, 1.2],
  metal: ['#596568', metal, 1.4],
  warehouse: ['#3d484b', warehouse, 2.2],
  warning: ['#242727', warning, 1.2],
  paving: ['#aaa69a', concrete, 2],
  grass: ['#56734c', ground, 2],
  flowerbed: ['#71834b', ground, 1],
  plaster: ['#e2ded0', concrete, 2],
  roof: ['#51443c', bricks, 1.6],
  wood: ['#79583a', crate, 1.4],
  water: ['#4e9ba6', ground, 2],
  iron: ['#252a2a', metal, 1.4],
  door: ['#573a2b', crate, 1.2],
  windowGlass: ['#315b68', concrete, 1],
  trim: ['#c8bda5', concrete, 1.4],
  gableRoof: ['#51443c', bricks, 1.6]
};

const materials = new Map();
function material(type) {
  if (!materials.has(type)) {
    const [color, draw] = styles[type];
    materials.set(type, new THREE.MeshLambertMaterial({ map: texture(color, draw) }));
  }
  return materials.get(type);
}

// Ajusta as coordenadas de textura para os tijolos não esticarem em peças grandes
function tile(geometry, w, h, d, size) {
  const uv = geometry.attributes.uv;
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  faces.forEach(([a, b], face) => {
    for (let i = face * 4; i < face * 4 + 4; i++) uv.setXY(i, uv.getX(i) * a / size, uv.getY(i) * b / size);
  });
}

let group = null; // mapa que está na cena

// Monta o mapa escolhido, substituindo o anterior. "solids" é esvaziado e preenchido de novo.
export function buildMap(scene, solids, key) {
  if (group) {
    scene.remove(group);
    group.traverse((object) => object.geometry?.dispose());
  }
  group = new THREE.Group();
  solids.length = 0;
  const { blocks, sky, ground: groundColor } = MAPS[key];
  const mapWalls = MAPS[key].walls ?? WALLS;
  scene.background.set(sky);
  scene.fog.color.set(sky);

  const floorTexture = texture(groundColor, ground);
  floorTexture.repeat.set(24, 24);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshLambertMaterial({ map: floorTexture }));
  floor.rotation.x = -Math.PI / 2;
  group.add(floor);

  for (const [type, x, z, w, d, h, base = 0] of [...mapWalls, ...blocks]) {
    let geometry;
    if (type === 'gableRoof') {
      // Telhado de duas águas: prisma triangular com cumeeira no eixo X.
      const positions = [
        -w/2,-h/2,-d/2,  w/2,-h/2,-d/2,  0,h/2,-d/2,
        -w/2,-h/2, d/2,  w/2,-h/2, d/2,  0,h/2, d/2
      ];
      geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex([
        0,2,1, 3,4,5, // empenas
        0,1,4, 0,4,3, // beiral
        1,2,5, 1,5,4, // água direita
        2,0,3, 2,3,5  // água esquerda
      ]);
      geometry.computeVertexNormals();
    } else {
      geometry = new THREE.BoxGeometry(w, h, d);
    }
    const size = styles[type][2];
    // Geometrias customizadas (ex.: telhado triangular) podem não ter UVs de BoxGeometry.
    if (size && geometry.attributes.uv) tile(geometry, w, h, d, size);
    const mesh = new THREE.Mesh(geometry, material(type));
    mesh.position.set(x, base + h / 2, z);
    group.add(mesh);
    solids.push(mesh);
  }
  // Detalhes exclusivos da Biquinha: peças decorativas ficam fora de "solids",
  // portanto enriquecem a fonte sem criar colisões invisíveis para os jogadores.
  if (key === 'pracinha') {
    const details = new THREE.Group();
    const woodDark = new THREE.MeshLambertMaterial({ color: 0x49301f });
    const woodLight = new THREE.MeshLambertMaterial({ color: 0x9a7046 });
    const ironDark = new THREE.MeshLambertMaterial({ color: 0x343b3a, metalness: .35, roughness: .7 });
    const stoneLight = new THREE.MeshLambertMaterial({ color: 0xb8aa91 });
    const waterMat = new THREE.MeshLambertMaterial({
      color: 0x65c4d0, transparent: true, opacity: .72
    });

    const add = (geometry, mat, x, y, z, rz = 0) => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.set(x, y, z);
      mesh.rotation.z = rz;
      details.add(mesh);
      return mesh;
    };

    // Beiral, cumeeira e caibros dão volume ao telhado da fonte.
    add(new THREE.BoxGeometry(5.15, .16, 4.15), woodDark, 0, 3.42, 0);
    add(new THREE.BoxGeometry(.16, .72, 4.05), woodLight, 0, 3.68, 0);
    for (const x of [-2.25, 2.25]) {
      add(new THREE.BoxGeometry(.13, .48, 4.05), woodLight, x, 3.48, 0);
    }
    // Travessas e mãos-francesas aparentes nos quatro cantos.
    for (const x of [-1.72, 1.72]) {
      for (const z of [-1.27, 1.27]) {
        add(new THREE.BoxGeometry(.13, 1.95, .13), woodDark, x, 1.78, z);
        add(new THREE.BoxGeometry(.78, .12, .12), woodLight, x + (x < 0 ? .31 : -.31), 2.55, z, x < 0 ? -.68 : .68);
      }
    }

    // Roda d'água circular, com aro, cubo central, raios e pás.
    const wheelX = 2.2, wheelY = 1.92, wheelZ = 0;
    add(new THREE.TorusGeometry(.88, .095, 10, 32), woodDark, wheelX, wheelY, wheelZ);
    add(new THREE.CylinderGeometry(.19, .19, .34, 16), ironDark, wheelX, wheelY, wheelZ)
      .rotation.x = Math.PI / 2;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      add(new THREE.BoxGeometry(1.55, .075, .075), woodLight,
        wheelX, wheelY, wheelZ, a);
      const px = wheelX + Math.cos(a) * .78;
      const py = wheelY + Math.sin(a) * .78;
      add(new THREE.BoxGeometry(.34, .13, .10), woodDark, px, py, wheelZ, a);
    }
    // Eixo atravessando a roda e suportes laterais.
    const axle = add(new THREE.CylinderGeometry(.10, .10, .72, 12), ironDark, wheelX, wheelY, wheelZ);
    axle.rotation.x = Math.PI / 2;

    // Bica metálica curva simplificada e filete de água caindo no tanque.
    const spout = add(new THREE.CylinderGeometry(.075, .11, .72, 12), ironDark, 0, 1.47, 1.62);
    spout.rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(.045, .065, .58, 10), waterMat, 0, 1.02, 1.92);
    add(new THREE.SphereGeometry(.10, 12, 8), waterMat, 0, .72, 1.92);

    // Bordas de pedra clara e pequenas pedras de acabamento ao redor do tanque.
    for (const x of [-2.48, 2.48]) {
      add(new THREE.BoxGeometry(.12, .12, 2.55), stoneLight, x, .78, 0);
    }
    for (const z of [-1.35, 1.35]) {
      add(new THREE.BoxGeometry(4.95, .12, .12), stoneLight, 0, .78, z);
    }
    // Placa discreta de identificação na frente da estrutura.
    add(new THREE.BoxGeometry(1.15, .34, .09), woodDark, 0, 2.55, 2.02);

    group.add(details);
  }

  scene.add(group);
  group.updateMatrixWorld(true);
}
