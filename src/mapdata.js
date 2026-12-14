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

// ---------- Labirinto ----------
// Desenho visto de cima: # é cerca viva, . é caminho. Cada casa tem 3,2 m de lado.
const MAZE = [
  '.............',
  '.###.#.#####.',
  '.#...#.....#.',
  '.#.#####.#.#.',
  '.....#...#...',
  '.###.#.#.###.',
  '...#.....#...',
  '.###.#.#.###.',
  '...#...#.....',
  '.#.#.#####.#.',
  '.#.....#...#.',
  '.#####.#.###.',
  '.............'
];
const CELL = 3.2;
const at = (index) => (index - 6) * CELL; // centro da casa

// Junta casas vizinhas da mesma linha em um bloco só
const MAZE_BLOCKS = MAZE.flatMap((line, row) => [...line.matchAll(/#+/g)].map(({ 0: run, index }) =>
  ['hedge', at(index + (run.length - 1) / 2), at(row), run.length * CELL, CELL, 2.8]));

const MAZE_SPAWNS = [[0, 6], [2, 0], [6, 0], [10, 0], [12, 2], [12, 6], [12, 10], [10, 12], [6, 12], [2, 12], [0, 10], [0, 2]]
  .map(([col, row]) => [at(col), at(row)]);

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
  labirinto: { name: 'Labirinto', blocks: MAZE_BLOCKS, spawns: MAZE_SPAWNS, sky: 0x2b3550, ground: '#6f6a55' }
};
export const DEFAULT_MAP = 'arena';
