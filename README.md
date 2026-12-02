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

O cliente usa WebSocket em `ws://<host>:3001`. Para jogar pela internet, hospede o servidor em uma máquina pública e configure HTTPS/WSS e firewall para a porta do servidor.

## Controles
- WASD: movimentação
- Mouse: olhar/mirar
- Clique esquerdo: disparar (segure para rajada na AK-47 e M4A1)
- Botão direito (segurar): mirar
- B: loja de armas
- TAB (segurar): placar
- 1–4: trocar de arma
- R: recarregar
- Espaço: pular
- ESC: liberar o mouse

## Regras da partida
- Round de 5 minutos ou até alguém fazer 10 abates. Depois de 8 segundos começa outro, com placar, dinheiro e armas zerados.
- Quem morre renasce em 3 segundos, com a munição das armas completa.
- Tiro na cabeça causa 2,5x o dano.
- A recarga leva de 1,3 a 2,4 segundos, conforme a arma. Trocar de arma cancela.

## Bots
Na tela inicial escolha quantos bots (0 a 7) e a dificuldade (fácil, normal, difícil). A escolha vale para a partida inteira: quem entra com outra configuração troca os bots de todo mundo. Quando o último jogador sai, os bots saem também.

Os bots rodam no servidor (`server/bots.js`): andam pelo mapa por uma grade de navegação, perseguem quem viram, investigam tiros ouvidos, viram para quem atirou neles e compram armas com o dinheiro dos abates. Eles atiram pelo mesmo cálculo dos jogadores, então paredes e caixas protegem de verdade.

## Mapa
O layout fica em `src/mapdata.js`. Caixas e muretas baixas podem ser escaladas pulando.

## Estado atual / limitações
- Arena com corredores, contêineres e caixas, bonecos animados, câmera em primeira pessoa, arma visual, HUD, munição e sincronização de jogadores.
- Acertos são validados no servidor (`server/world.js`): o cliente manda só a direção do tiro, e o servidor traça o raio a partir da posição do atirador, contra paredes, blocos e as caixas de acerto (corpo e cabeça). Para compensar a latência, o servidor confere o tiro contra onde os alvos estavam um pouco no passado (meia ida e volta da rede + 90 ms, no máximo 300 ms).
- Ainda confiamos no cliente para a posição (só há limite de área) e para a direção da mira, então speed hack e aimbot continuam possíveis.
- Próximas etapas recomendadas: movimento validado no servidor, equipes, autenticação.
