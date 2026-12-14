// Layouts dos mapas, compartilhado pelo cliente (visual/colisão) e servidor (tiros, bots e renascimento).
// Cada bloco: [tipo, x, z, largura, profundidade, altura, base opcional].
function mirror(list) {
  return (type, x, z, w, d, h, base) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) list.push([type, x * sx, z * sz, w, d, h, base]);
  };
}
function bothX(list) {
  return (type, x, z, w, d, h, base) => {
    for (const sx of [-1, 1]) list.push([type, x * sx, z, w, d, h, base]);
  };
}

// ---------- Arena ----------
const arena = [];
let four = mirror(arena);
four('brick', 5.5, 11, 6, .8, 2.8);
four('brick', 13.5, 5.5, .8, 5, 2.8);
four('concrete', 17.5, 13.5, 4, .8, 2.8);
four('concrete', 15.9, 15.4, .8, 3, 2.8);
four('crate', 4.2, 4.2, 1.3, 1.3, .9);
four('crate', 11, 17, 1.4, 1.4, .9);
four('crate', 19, 7, 1.4, 1.4, 1.8);
four('crate', 19, 5.6, 1.4, 1.4, .9);
four('barrier', 9, 7.5, 2.6, .6, 1.05);

const ARENA_BLOCKS = [
  ...arena,
  ['brick', 0, 0, 3.4, 3.4, 2.4],
  ['containerRed', -9, 0, 2.4, 5.4, 2.4],
  ['containerBlue', 9, 0, 2.4, 5.4, 2.4],
  ['containerGreen', 0, -17, 5.4, 2.4, 2.4],
  ['containerGreen', 0, 17, 5.4, 2.4, 2.4],
  ['crate', -9, 3.4, 1.4, 1.4, .9],
  ['crate', 9, -3.4, 1.4, 1.4, .9],
  ['crate', 3.4, -17, 1.4, 1.4, .9],
  ['crate', -3.4, 17, 1.4, 1.4, .9],
  ['barrier', -17.5, 0, .6, 3.4, 1.05],
  ['barrier', 17.5, 0, .6, 3.4, 1.05]
];

// ---------- Vila do Deserto ----------
const village = [];
four = mirror(village);
four('sandstone', 10, 10, 6, 6, 3.2);
four('sandstone', 17.5, 4.5, 5, .8, 2.8);
four('crate', 6.2, 10, 1.4, 1.4, .9);
four('crate', 16, 16, 1.4, 1.4, 1.8);
four('crate', 16, 17.4, 1.4, 1.4, .9);
four('sandbag', 3.5, 16, 2.6, .6, 1.05);
four('sandbag', 4.5, 3.5, .6, 2.6, 1.05);

const VILLAGE_BLOCKS = [
  ...village,
  ['stone', 0, 0, 2.6, 2.6, 1.05],
  ['sandstone', 0, -11, 7, .8, 2.8],
  ['sandstone', 0, 11, 7, .8, 2.8],
  ['sandstone', -12.5, 0, .8, 5, 2.8],
  ['sandstone', 12.5, 0, .8, 5, 2.8],
  ['containerRed', 0, -18, 2.4, 4, 2.4],
  ['containerBlue', 0, 18, 2.4, 4, 2.4]
];

// ---------- Distrito Industrial ----------
// Três rotas entre os lados: corredor central, rua dos galpões e passagem lateral.
// O layout é espelhado para manter distâncias e oportunidades equivalentes.
const industrial = [];
four = mirror(industrial);
const xPair = bothX(industrial);

four('metal', 8.5, 5.5, .75, 10, 4.2);          // paredes externas dos galpões
xPair('warehouse', 13.2, 0, 5.4, 9.5, 5.2);    // galpões laterais
four('concrete', 5.2, 11.5, 5.8, .8, 2.8);     // divisórias da rua superior/inferior
four('barrier', 3.3, 15, 3.2, .65, 1.05);      // cobertura baixa
four('crate', 4.1, 5.2, 1.5, 1.5, 1.2);
four('crate', 17.2, 9.2, 1.5, 1.5, 1.2);
four('sandbag', 17.5, 16, 2.8, .65, 1.05);
four('metal', 18.8, 4.8, .7, 3.8, 2.4);        // proteção da passagem lateral

const INDUSTRIAL_BLOCKS = [
  ...industrial,
  ['warehouse', 0, 0, 4.8, 6.2, 4.6],           // estrutura central: força disputa por controle
  ['metal', 0, -9.2, 6.8, .7, 3.2],
  ['metal', 0, 9.2, 6.8, .7, 3.2],
  ['containerRed', -3.2, -3.8, 2.2, 4.8, 2.4],
  ['containerBlue', 3.2, 3.8, 2.2, 4.8, 2.4],
  ['crate', -3.2, 4.2, 1.4, 1.4, 1.1],
  ['crate', 3.2, -4.2, 1.4, 1.4, 1.1],
  ['barrier', -17.5, 0, .65, 4.2, 1.05],
  ['barrier', 17.5, 0, .65, 4.2, 1.05],
  ['warning', -12.5, -10.5, 2.2, .35, 1.8],
  ['warning', 12.5, 10.5, 2.2, .35, 1.8]
];

export const WALLS = [
  ['concrete', 0, -22, 46, 1, 5],
  ['concrete', 0, 22, 46, 1, 5],
  ['concrete', -23, 0, 1, 45, 5],
  ['concrete', 23, 0, 1, 45, 5]
];

const SPAWNS = [
  [-20, -19], [20, -19], [-20, 19], [20, 19],
  [-20, 0], [20, 0], [-7, -19.5], [7, 19.5],
  [7, -19.5], [-7, 19.5], [0, -7], [0, 7]
];

const INDUSTRIAL_SPAWNS = [
  [-18, -18], [-12, -18], [-6, -18], [6, -18], [12, -18], [18, -18],
  [-18, 18], [-12, 18], [-6, 18], [6, 18], [12, 18], [18, 18],
  [-20, 0], [20, 0]
];

export const MAPS = {
  arena: { name: 'Arena', blocks: ARENA_BLOCKS, spawns: SPAWNS, sky: 0x91a0a4, ground: '#8b8570' },
  vila: { name: 'Vila do Deserto', blocks: VILLAGE_BLOCKS, spawns: SPAWNS, sky: 0xd8c29a, ground: '#c4a46c' },
  distrito: { name: 'Distrito Industrial', blocks: INDUSTRIAL_BLOCKS, spawns: INDUSTRIAL_SPAWNS, sky: 0x9aa6aa, ground: '#62645f' }
};
export const DEFAULT_MAP = 'arena';
