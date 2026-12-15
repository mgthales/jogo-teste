import * as THREE from 'three';
import { MAPS, WALLS, MAP_LAYOUT_SCALE, MAP_BOUNDS } from './mapdata.js';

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
  const layoutScale = MAP_LAYOUT_SCALE[key] ?? 1;
  scene.background.set(sky);
  scene.fog.color.set(sky);

  const floorTexture = texture(groundColor, ground);
  floorTexture.repeat.set(key === 'pracinha' ? 20 : 24, key === 'pracinha' ? 20 : 24);
  if (key === 'pracinha') {
    // Contorno orgânico do terreno: a praça deixa de ser um quadrado fechado
    // e acompanha os recuos das ruas e calçadas do entorno.
    const makePolygon = (points, y, mat, target = group) => {
      const shape = new THREE.Shape();
      shape.moveTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
      shape.closePath();
      const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = y;
      target.add(mesh);
      return mesh;
    };
    const terrain = [
      [-29,-34],[-13,-37],[4,-36],[17,-33],[31,-27],[36,-14],
      [34,1],[38,15],[31,29],[17,34],[2,32],[-12,36],
      [-27,29],[-34,16],[-32,2],[-37,-13]
    ];
    makePolygon(terrain, -.16, new THREE.MeshLambertMaterial({ map: floorTexture, side: THREE.DoubleSide }));

    // Ruas contornando a praça, com passeios de concreto em vez de um muro quadrado.
    const asphaltMat = new THREE.MeshLambertMaterial({ color: 0x45494a, side: THREE.DoubleSide });
    const sidewalkMat = new THREE.MeshLambertMaterial({ color: 0xb9b6ad, side: THREE.DoubleSide });
    makePolygon([[-35,-38],[-13,-41],[7,-40],[22,-37],[36,-31],[39,-27],[32,-25],[17,-30],[3,-33],[-14,-34],[-31,-31]], -.22, asphaltMat);
    makePolygon([[34,-27],[40,-25],[42,-10],[40,7],[43,21],[36,34],[30,31],[35,17],[32,1],[34,-14]], -.22, asphaltMat);
    makePolygon([[-32,-31],[-14,-34],[3,-33],[17,-30],[32,-25],[30,-23],[16,-27],[2,-30],[-14,-31],[-31,-28]], -.10, sidewalkMat);
    makePolygon([[32,-25],[35,-23],[37,-9],[35,7],[38,20],[32,30],[29,28],[34,17],[31,1],[33,-13]], -.10, sidewalkMat);

    // Patamares suaves de calçada para quebrar o aspecto de arena plana.
    const stepMat = new THREE.MeshLambertMaterial({ color: 0xaaa69d });
    const terrace = new THREE.Mesh(new THREE.BoxGeometry(23, .18, 1.25), stepMat);
    terrace.position.set(-1.0, -.035, -17.0);
    group.add(terrace);
    const terrace2 = new THREE.Mesh(new THREE.BoxGeometry(1.15, .18, 19), stepMat);
    terrace2.position.set(18.5, -.035, 2.0);
    group.add(terrace2);
  } else {
    const floorSize = (MAP_BOUNDS[key] ?? 45) * 2 + 10;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(floorSize, floorSize), new THREE.MeshLambertMaterial({ map: floorTexture }));
    floor.rotation.x = -Math.PI / 2;
    group.add(floor);
  }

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
    mesh.position.set(x * layoutScale, base + h / 2, z * layoutScale);
    group.add(mesh);
    solids.push(mesh);
  }
  // Bica central reconstruída conforme a foto de referência:
  // grande cobertura quadrada rasa, com beiral largo e um pilar central.
  // Tudo é decorativo; a colisão principal continua nos blocos do mapa.
  if (key === 'pracinha') {
    const details = new THREE.Group();
    const concreteMat = new THREE.MeshLambertMaterial({ color: 0xaaa69c });
    const concreteDark = new THREE.MeshLambertMaterial({ color: 0x77766f });
    const woodMat = new THREE.MeshLambertMaterial({ color: 0x684532 });
    const roofTop = new THREE.MeshLambertMaterial({ color: 0x51443c });
    const roofUnder = new THREE.MeshLambertMaterial({ color: 0x8a6650 });

    const add = (geometry, mat, x, y, z) => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.set(x, y, z);
      details.add(mesh);
      return mesh;
    };

    // Base escalonada de concreto, como o pedestal largo visto na fotografia.
    add(new THREE.BoxGeometry(5.8, .24, 4.8), concreteDark, 0, .18, 0);
    add(new THREE.BoxGeometry(5.35, .28, 4.35), concreteMat, 0, .42, 0);
    add(new THREE.BoxGeometry(4.65, .20, 3.75), concreteDark, 0, .66, 0);
    add(new THREE.BoxGeometry(4.35, .18, 3.45), concreteMat, 0, .83, 0);

    // Pilar único e largo no centro, com acabamento de madeira escura.
    add(new THREE.BoxGeometry(1.72, 2.62, 1.55), woodMat, 0, 2.22, 0);
    add(new THREE.BoxGeometry(1.92, .16, 1.72), concreteDark, 0, 3.58, 0);
    add(new THREE.BoxGeometry(1.82, .10, 1.62), concreteMat, 0, 3.70, 0);

    // Cobertura baixa e muito mais larga que o pilar, com beirais pronunciados.
    add(new THREE.BoxGeometry(8.6, .18, 6.8), roofTop, 0, 4.18, 0);
    add(new THREE.BoxGeometry(8.25, .12, 6.45), roofUnder, 0, 4.03, 0);
    // Faixa de acabamento escura contornando todo o beiral.
    add(new THREE.BoxGeometry(8.65, .22, .16), concreteDark, 0, 4.12, 3.34);
    add(new THREE.BoxGeometry(8.65, .22, .16), concreteDark, 0, 4.12, -3.34);
    add(new THREE.BoxGeometry(.16, .22, 6.55), concreteDark, 4.24, 4.12, 0);
    add(new THREE.BoxGeometry(.16, .22, 6.55), concreteDark, -4.24, 4.12, 0);

    // Parte superior levemente elevada, dando a silhueta de telhado largo e baixo.
    add(new THREE.BoxGeometry(6.6, .12, 4.8), roofTop, 0, 4.34, 0);
    // Pequenos painéis de madeira sob a cobertura, sem transformar em telhado de casa.
    for (let x = -3.4; x <= 3.4; x += .55) {
      add(new THREE.BoxGeometry(.035, .012, 6.15), woodMat, x, 3.965, 0);
    }

    // Placa informativa frontal no corpo central.
    add(new THREE.BoxGeometry(.72, .48, .035), concreteMat, 0, 2.82, .795);
    // Colisor da cobertura da bica: permite subir e caminhar sobre o telhado.
    const roofCollider = new THREE.Mesh(
      new THREE.BoxGeometry(8.6, .18, 6.8),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    roofCollider.position.set(0, 4.18, 0);
    group.add(roofCollider);
    solids.push(roofCollider);
    group.add(details);
  }
  // Quadra cercada ao lado da Biquinha, inspirada na foto enviada.
  // A estrutura é decorativa e não adiciona colisores invisíveis.
  if (key === 'pracinha') {
    const court = new THREE.Group();
    const turf = new THREE.MeshLambertMaterial({ color: 0x397d55 });
    const asphalt = new THREE.MeshLambertMaterial({ color: 0xaaa99f });
    const blue = new THREE.MeshLambertMaterial({ color: 0x176bba });
    const blueLight = new THREE.MeshLambertMaterial({ color: 0x398bd0 });
    const white = new THREE.MeshBasicMaterial({ color: 0xf0eee3 });
    const netMat = new THREE.LineBasicMaterial({ color: 0x9bb6bb, transparent: true, opacity: .72 });
    const add = (geometry, mat, x, y, z, parent = court) => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };

    const cx = 13.0 * layoutScale, cz = 0, width = 11.0, depth = 15.0;
    // Piso esportivo verde, com faixa externa de concreto.
    add(new THREE.BoxGeometry(width + .8, .16, depth + .8), asphalt, cx, .02, cz);
    add(new THREE.BoxGeometry(width, .10, depth), turf, cx, .15, cz);
    // Linhas da quadra e círculo central.
    const line = (x, z, w, d) => add(new THREE.BoxGeometry(w, .018, d), white, x, .21, z);
    line(cx, cz - depth/2 + .12, width, .055);
    line(cx, cz + depth/2 - .12, width, .055);
    line(cx - width/2 + .12, cz, .055, depth);
    line(cx + width/2 - .12, cz, .055, depth);
    line(cx, cz, width, .045);
    const circle = new THREE.Mesh(new THREE.TorusGeometry(1.65, .035, 6, 48), white);
    circle.rotation.x = Math.PI / 2;
    circle.position.set(cx, .225, cz);
    court.add(circle);
    for (const z of [cz - depth/2 + 2.8, cz + depth/2 - 2.8]) {
      line(cx, z, 5.4, .04);
      line(cx - 2.7, z + (z < cz ? 1.35 : -1.35), .04, 2.7);
      line(cx + 2.7, z + (z < cz ? 1.35 : -1.35), .04, 2.7);
    }

    // Alambrado alto: postes azuis, travessas e malha metálica em grade.
    const xL = cx - width/2 - .35, xR = cx + width/2 + .35;
    const zF = cz - depth/2 - .35, zB = cz + depth/2 + .35;
    const fenceH = 3.45;
    const post = (x,z,h=fenceH) => add(new THREE.BoxGeometry(.13,h,.13), blue, x, h/2 + .24, z);
    const railX = (z,y) => add(new THREE.BoxGeometry(width + .7,.10,.10), blueLight,cx,y,z);
    const railZ = (x,y) => add(new THREE.BoxGeometry(.10,.10,depth + .7), blueLight,x,y,cz);
    for (let x=xL; x<=xR+.01; x+=2.35) { post(x,zF); post(x,zB); }
    for (let z=zF; z<=zB+.01; z+=2.5) { post(xL,z); post(xR,z); }
    for (const y of [ .32, 1.85, 3.62 ]) {
      railX(zF,y); railX(zB,y); railZ(xL,y); railZ(xR,y);
    }

    // Malha de alambrado em painéis, com fios verticais e horizontais.
    const segments = [];
    const wirePanel = (x1,z1,x2,z2) => {
      const horizontal = Math.abs(x2-x1) > Math.abs(z2-z1);
      const length = horizontal ? Math.abs(x2-x1) : Math.abs(z2-z1);
      const steps = Math.ceil(length/.42);
      for(let i=0;i<=steps;i++) {
        const t=i/steps;
        const x=x1+(x2-x1)*t, z=z1+(z2-z1)*t;
        segments.push(x,.35,z, x,3.55,z);
      }
      for(let y=.42;y<=3.5;y+=.42) segments.push(x1,y,z1,x2,y,z2);
    };
    // Abertura central de 2,5 unidades para entrar na quadra.
    wirePanel(xL,zF,cx-1.25,zF); wirePanel(cx+1.25,zF,xR,zF);
    wirePanel(xL,zB,xR,zB);
    wirePanel(xL,zF,xL,zB); wirePanel(xR,zF,xR,zB);
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position',new THREE.Float32BufferAttribute(segments,3));
    court.add(new THREE.LineSegments(wireGeo,netMat));

    // Entrada frontal permanentemente aberta, com laterais reforçadas.
    const gateZ = zF;
    for (const x of [cx-1.3,cx+1.3]) {
      add(new THREE.BoxGeometry(.14,2.35,.14),blue,x,1.415,gateZ);
      add(new THREE.BoxGeometry(.32,.12,.18),blueLight,x,2.62,gateZ);
    }
    // Pequena soleira rebaixada, sem bloquear a passagem.

    // Traves pequenas nas extremidades da quadra.
    for (const z of [cz-depth/2+1.0,cz+depth/2-1.0]) {
      add(new THREE.BoxGeometry(2.4,1.65,.10),white,cx,.24+.825,z);
      for (const x of [cx-1.2,cx+1.2]) add(new THREE.BoxGeometry(.10,1.75,.10),white,x,1.115,z);
      add(new THREE.BoxGeometry(2.5,.10,.10),white,cx,1.99,z);
    }

    group.add(court);

    // Colisores invisíveis alinhados ao alambrado: impedem atravessar a tela.
    // A entrada também fica bloqueada como um portão fechado.
    const fenceCollision = new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0, depthWrite: false
    });
    const addFenceCollider = (x, z, w, d) => {
      const collider = new THREE.Mesh(new THREE.BoxGeometry(w, fenceH, d), fenceCollision);
      collider.position.set(x, fenceH / 2 + .24, z);
      group.add(collider);
      solids.push(collider);
    };
    const fenceThickness = .24;
    // Divide o colisor frontal em dois trechos e preserva o vão de entrada.
    addFenceCollider((xL + cx - 1.25) / 2, zF, (cx - 1.25) - xL, fenceThickness);
    addFenceCollider((cx + 1.25 + xR) / 2, zF, xR - (cx + 1.25), fenceThickness);
    addFenceCollider(cx, zB, width + .7, fenceThickness);
    addFenceCollider(xL, cz, fenceThickness, depth + .7);
    addFenceCollider(xR, cz, fenceThickness, depth + .7);
  }

  // Área de convivência da praça: piso vermelho, pergolado de madeira,
  // mesas com bancos e guarda-corpo azul conforme a nova foto de referência.
  if (key === 'pracinha') {
    const social = new THREE.Group();
    const redFloor = new THREE.MeshLambertMaterial({ color: 0xa94f4b });
    const wood = new THREE.MeshLambertMaterial({ color: 0x9b6040 });
    const woodDark = new THREE.MeshLambertMaterial({ color: 0x68432f });
    const blueRail = new THREE.MeshLambertMaterial({ color: 0x4b9bc4 });
    const concrete = new THREE.MeshLambertMaterial({ color: 0xbab6aa });

    const sx = -6.0 * layoutScale, sz = -7.0 * layoutScale;
    const sw = 10.2, sd = 11.5;
    const add = (geometry, mat, x, y, z, parent = social) => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };

    // Plataforma elevada em tom terracota/vermelho.
    add(new THREE.BoxGeometry(sw, .20, sd), redFloor, sx, .04, sz);
    add(new THREE.BoxGeometry(sw + .24, .12, .18), concrete, sx, -.02, sz - sd/2);
    add(new THREE.BoxGeometry(sw + .24, .12, .18), concrete, sx, -.02, sz + sd/2);

    // Pergolado aberto: quatro pilares robustos e vigas superiores.
    const px = [-3.85, 3.85], pz = [-4.15, 4.15];
    for (const dx of px) for (const dz of pz) {
      // Pilares quadrados de madeira, como os troncos robustos da referência.
      add(new THREE.BoxGeometry(.34, 3.12, .34), wood, sx + dx, 1.68, sz + dz);
      add(new THREE.BoxGeometry(.48, .18, .48), woodDark, sx + dx, 3.28, sz + dz);
      add(new THREE.BoxGeometry(.40, .10, .40), wood, sx + dx, .16, sz + dz);
    }
    add(new THREE.BoxGeometry(8.45, .30, .34), woodDark, sx, 3.30, sz - 4.15);
    add(new THREE.BoxGeometry(8.45, .30, .34), woodDark, sx, 3.30, sz + 4.15);
    add(new THREE.BoxGeometry(.34, .30, 8.45), woodDark, sx - 3.85, 3.30, sz);
    add(new THREE.BoxGeometry(.34, .30, 8.45), woodDark, sx + 3.85, 3.30, sz);
    // Travessas de madeira no topo, deixando o pergolado vazado.
    for (let z = -3.7; z <= 3.71; z += .72) {
      add(new THREE.BoxGeometry(8.05, .16, .20), wood, sx, 3.48, sz + z);
    }

    // Três conjuntos de mesas e bancos de praça.
    const picnicTable = (x, z) => {
      add(new THREE.BoxGeometry(2.15, .16, .82), wood, x, .98, z);
      add(new THREE.BoxGeometry(.14, .82, .14), woodDark, x - .72, .54, z);
      add(new THREE.BoxGeometry(.14, .82, .14), woodDark, x + .72, .54, z);
      for (const side of [-1, 1]) {
        add(new THREE.BoxGeometry(2.05, .15, .32), woodDark, x, .68, z + side * .92);
        for (const dx of [-.72, .72]) {
          add(new THREE.BoxGeometry(.12, .62, .12), wood, x + dx, .36, z + side * .92);
        }
      }
    };
    picnicTable(sx - 1.0, sz - 2.35);
    picnicTable(sx + 1.0, sz + 2.25);

    // Guarda-corpo azul nas laterais e no fundo; frente aberta para acesso.
    const railPost = (x, z) => add(new THREE.BoxGeometry(.12, 1.0, .12), blueRail, x, .72, z);
    const railX = (x1, x2, z, y) => add(new THREE.BoxGeometry(x2 - x1, .10, .10), blueRail, (x1 + x2)/2, y, z);
    const railZ = (x, z1, z2, y) => add(new THREE.BoxGeometry(.10, .10, z2 - z1), blueRail, x, y, (z1 + z2)/2);
    const left = sx - sw/2, right = sx + sw/2, front = sz - sd/2, back = sz + sd/2;
    for (let x = left; x <= right + .01; x += 2.0) { railPost(x, front); railPost(x, back); }
    for (let z = front; z <= back + .01; z += 2.0) { railPost(left, z); railPost(right, z); }
    for (const y of [.48, 1.02]) {
      railX(left, right, back, y);
      railZ(left, front, back, y);
      railZ(right, front, back, y);
      // Na frente, dois trechos deixam uma passagem central.
      railX(left, sx - 1.15, front, y);
      railX(sx + 1.15, right, front, y);
    }

    group.add(social);

    // Pista de skate ao lado do pergolado: plataforma de concreto e duas rampas.
    const skate = new THREE.Group();
    const skateConcrete = new THREE.MeshLambertMaterial({ color: 0xaaa99f });
    const coping = new THREE.MeshLambertMaterial({ color: 0x555b5d });
    const skateX = -17.2 * layoutScale, skateZ = -7.0 * layoutScale;
    const skateW = 8.4, skateD = 9.4;
    const addSkate = (geometry, mat, x, y, z, parent = skate) => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    addSkate(new THREE.BoxGeometry(skateW, .22, skateD), skateConcrete, skateX, .02, skateZ);

    // Half-pipe verdadeiro: transições curvas nas duas extremidades,
    // com uma área plana central para ganhar velocidade.
    const halfWidth = skateW - .5;
    const halfLength = skateD - .5;
    const flatHalf = 1.7;
    const transitionRadius = (halfLength / 2) - flatHalf;
    const topHeight = 1.65;
    const rows = 48, cols = 12;
    const vertices = [], indices = [];
    for (let iz = 0; iz <= rows; iz++) {
      const zLocal = -halfLength/2 + (halfLength * iz / rows);
      const abs = Math.abs(zLocal);
      let y = .16;
      if (abs > flatHalf) {
        const t = Math.min(transitionRadius, abs - flatHalf);
        y += topHeight * (1 - Math.sqrt(Math.max(0, 1 - (t / transitionRadius) ** 2)));
      }
      for (let ix = 0; ix <= cols; ix++) {
        const xLocal = -halfWidth/2 + halfWidth * ix / cols;
        vertices.push(xLocal, y, zLocal);
      }
    }
    for (let iz = 0; iz < rows; iz++) {
      for (let ix = 0; ix < cols; ix++) {
        const a = iz * (cols + 1) + ix;
        const b = a + cols + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const halfGeo = new THREE.BufferGeometry();
    halfGeo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    halfGeo.setIndex(indices);
    halfGeo.computeVertexNormals();
    const halfSurface = addSkate(halfGeo, skateConcrete, skateX, .12, skateZ);
    halfSurface.material.side = THREE.DoubleSide;

    // Revestimento lateral maciço acompanhando o perfil curvo da pista.
    // As duas faces deixam o half-pipe visualmente fechado, sem virar uma caixa.
    for (const side of [-1, 1]) {
      const sideVertices = [], sideIndices = [];
      for (let iz = 0; iz <= rows; iz++) {
        const zLocal = -halfLength/2 + halfLength * iz / rows;
        const abs = Math.abs(zLocal);
        let surfaceY = .16;
        if (abs > flatHalf) {
          const t = Math.min(transitionRadius, abs - flatHalf);
          surfaceY += topHeight * (1 - Math.sqrt(Math.max(0, 1 - (t / transitionRadius) ** 2)));
        }
        sideVertices.push(side * (halfWidth/2), .12, zLocal);
        sideVertices.push(side * (halfWidth/2), .12 + surfaceY, zLocal);
      }
      for (let iz = 0; iz < rows; iz++) {
        const a = iz * 2;
        sideIndices.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
      }
      const sideGeo = new THREE.BufferGeometry();
      sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(sideVertices, 3));
      sideGeo.setIndex(sideIndices);
      sideGeo.computeVertexNormals();
      const sideMesh = addSkate(sideGeo, skateConcrete, skateX, 0, skateZ);
      sideMesh.material.side = THREE.DoubleSide;
    }

    // Copings metálicos no topo das duas paredes curvas.
    for (const z of [-halfLength/2, halfLength/2]) {
      addSkate(new THREE.CylinderGeometry(.07,.07,halfWidth,12,12),
        coping, skateX, .12 + topHeight + .16, skateZ + z)
        .rotation.z = Math.PI / 2;
    }
    // Colisão nas duas paredes laterais: bloqueia atravessar a pista.
    for (const x of [-halfWidth/2, halfWidth/2]) {
      const wallCollider = new THREE.Mesh(new THREE.BoxGeometry(.24, topHeight + .35, halfLength),
        new THREE.MeshBasicMaterial({ transparent:true, opacity:0, depthWrite:false }));
      wallCollider.position.set(skateX + x, (topHeight + .35)/2 + .12, skateZ);
      group.add(wallCollider);
      solids.push(wallCollider);
    }
    // Superfície de rolamento tratada por groundAt no cliente.
    group.add(skate);
  }

  scene.add(group);
  group.updateMatrixWorld(true);
}
