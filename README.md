# Classic FPS — protótipo multiplayer de navegador

Protótipo inicial de FPS 3D low-poly com Three.js e servidor multiplayer via WebSocket.

## Requisitos
- Node.js 20 ou superior
- npm

## Executar localmente
1. Extraia o projeto.
2. Abra um terminal na pasta do projeto.
3. Instale as dependências:
   ```bash
   npm install
   ```
4. Inicie servidor e cliente:
   ```bash
   npm run dev
   ```
5. Abra `http://localhost:5173` em duas abas ou em dois computadores na mesma rede.

Em desenvolvimento, o Vite repassa `/ws` e `/api` para o servidor na porta 3001. Em produção (`npm run build && npm start`), tudo é servido pela porta 3001. Para jogar pela internet, hospede o servidor em uma máquina pública e configure HTTPS/WSS e firewall para a porta do servidor.

## Controles
- WASD: movimentação
- Mouse: olhar/mirar
- Clique esquerdo: disparar (segure para rajada na AK-47 e M4A1)
- Botão direito (segurar): mirar
- B: loja de armas
- TAB (segurar): placar
- O: configurações (sensibilidade do mouse e volume, salvas no navegador)
- 1: fuzil (AK-47 ou M4A1) · 2: pistola · 3: faca (ataque corpo a corpo)
- R: recarregar
- Espaço: pular
- C ou Ctrl: agachar
- 4: Desert Eagle
- G: lançar granada
- M: mostrar/esconder o minimapa
- ESC: menu de pausa (continuar, configurações ou sair da partida)

## Regras da partida
- Round de 5 minutos ou até a meta de abates (10 individual, 25 por equipe). Depois de 8 segundos começa outro, com placar, dinheiro e armas zerados.
- Quem morre renasce em 3 segundos, com a munição das armas completa. A faca e a pistola ficam sempre no inventário; comprar AK-47 ou M4A1 adiciona o fuzil sem remover as outras armas.
- Tiro na cabeça causa 2,5x o dano.
- A recarga leva de 1,3 a 2,4 segundos, conforme a arma. Trocar de arma cancela.

## Granadas, sequências e minimapa
- Granada: $300 na loja, no máximo 2. Explode em 2,2 s, quica nas paredes, fere inimigos e você mesmo (não fere aliados) e é perdida ao morrer. Os bots não lançam granadas.
- Sequência: 3, 5, 7 e 10 abates sem morrer são anunciados e dão $200 extras.
- Minimapa: mostra paredes, aliados, granadas e inimigos que acabaram de atirar.
- Sons: gerados por `node scripts/gerar-sons.mjs` em `public/sounds`; substitua os `.wav` para trocar.

## Modos
- **Todos contra todos**: round de 5 minutos ou até alguém fazer 10 abates.
- **Equipes (Azul × Laranja)**: vence o time que chegar a 50 abates (`TEAM_KILL_LIMIT`). Cada time nasce do seu lado do mapa, não há fogo amigo (a bala atravessa aliados) e o nome dos aliados aparece sobre a cabeça. Quem entra vai para o time com menos jogadores, e os bots se redistribuem para equilibrar.

O modo é escolhido na tela inicial. Quem entra com outro modo troca o modo da partida para todo mundo e começa um round novo.

## Mapas
- **Arena**: corredores, contêineres e caixas.
- **Vila do Deserto**: quatro casas, ruas e uma praça com um poço no meio.
- **Distrito Industrial**: mapa tático autoral com galpões metálicos, corredor central, rotas laterais, contêineres e coberturas baixas.
- **Oásis do Canyon**: vila desértica irregular construída em um canyon, com bairros, casas, vielas, mercado central, pátios e paredões naturais.

O mapa é escolhido na tela inicial. Como o modo, vale para a partida inteira: quem entra escolhendo outro mapa troca o mapa de todo mundo e começa um round novo.

## Bots
Na tela inicial escolha quantos bots (0 a 7) e a dificuldade (fácil, normal, difícil). A escolha vale para a partida inteira: quem entra com outra configuração troca os bots de todo mundo. Quando o último jogador sai, os bots saem também.

Os bots rodam no servidor (`server/bots.js`): andam pelo mapa por uma grade de navegação, perseguem quem viram, investigam tiros ouvidos, viram para quem atirou neles e compram armas com o dinheiro dos abates. Eles atiram pelo mesmo cálculo dos jogadores, então paredes e caixas protegem de verdade.

## Layout dos mapas
Os layouts ficam em `src/mapdata.js`. A geometria é compartilhada entre o cliente e o servidor, então os obstáculos também bloqueiam tiros e são considerados pela navegação dos bots. Caixas e muretas baixas podem ser escaladas pulando.

## Estado atual / limitações
- Mapas 3D com câmera em primeira pessoa, arma visual, HUD, munição e sincronização de jogadores.
- Acertos são validados no servidor (`server/world.js`): o cliente manda só a direção do tiro, e o servidor traça o raio a partir da posição do atirador, contra paredes, blocos e as caixas de acerto (corpo e cabeça). Para compensar a latência, o servidor confere o tiro contra onde os alvos estavam um pouco no passado (meia ida e volta da rede + 90 ms, no máximo 300 ms).
- Ainda confiamos no cliente para a posição (só há limite de área) e para a direção da mira, então speed hack e aimbot continuam possíveis.
- Próximas etapas recomendadas: movimento validado no servidor, autenticação.
