// Layouts dos mapas, usado pelo jogo (visual e colisão) e pelo servidor (renascimento).
// Cada bloco: [tipo, x, z, largura (x), profundidade (z), altura, base opcional]
// Descreve um canto do mapa e espelha nos quatro
function mirror(list) {
  return (type, x, z, w, d, h, base) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) list.push([type, x * sx, z * sz, w, d, h, base]);
  };
}

// ---------- Arena ----------
const arena = [];
let four = mirror(arena);

four('brick', 5.5, 11, 6, .8, 2.8);        // muros que formam os corredores
four('brick', 13.5, 5.5, .8, 5, 2.8);
four('concrete', 17.5, 13.5, 4, .8, 2.8);  // abrigos nos cantos
four('concrete', 15.9, 15.4, .8, 3, 2.8);
four('crate', 4.2, 4.2, 1.3, 1.3, .9);     // caixas em que dá para subir
four('crate', 11, 17, 1.4, 1.4, .9);
four('crate', 19, 7, 1.4, 1.4, 1.8);
four('crate', 19, 5.6, 1.4, 1.4, .9);
four('barrier', 9, 7.5, 2.6, .6, 1.05);    // muretas para se abaixar atrás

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

four('sandstone', 10, 10, 6, 6, 3.2);       // quatro casas que formam as ruas
four('sandstone', 17.5, 4.5, 5, .8, 2.8);   // muros nas ruas laterais
four('crate', 6.2, 10, 1.4, 1.4, .9);       // caixas encostadas nas casas
four('crate', 16, 16, 1.4, 1.4, 1.8);
four('crate', 16, 17.4, 1.4, 1.4, .9);
four('sandbag', 3.5, 16, 2.6, .6, 1.05);    // sacos de areia para se abaixar atrás
four('sandbag', 4.5, 3.5, .6, 2.6, 1.05);

const VILLAGE_BLOCKS = [
  ...village,
  ['stone', 0, 0, 2.6, 2.6, 1.05],          // poço no meio da praça
  ['sandstone', 0, -11, 7, .8, 2.8],
  ['sandstone', 0, 11, 7, .8, 2.8],
  ['sandstone', -12.5, 0, .8, 5, 2.8],
  ['sandstone', 12.5, 0, .8, 5, 2.8],
  ['containerRed', 0, -18, 2.4, 4, 2.4],
  ['containerBlue', 0, 18, 2.4, 4, 2.4]
];

// Muros externos, iguais em todos os mapas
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

// sky: cor do céu e da neblina; ground: cor do chão
export const MAPS = {
  arena: { name: 'Arena', blocks: ARENA_BLOCKS, spawns: SPAWNS, sky: 0x91a0a4, ground: '#8b8570' },
  vila: { name: 'Vila do Deserto', blocks: VILLAGE_BLOCKS, spawns: SPAWNS, sky: 0xd8c29a, ground: '#c4a46c' }
};
export const DEFAULT_MAP = 'arena';
