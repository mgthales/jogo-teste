# Classic FPS — protótipo multiplayer de navegador

Protótipo inicial de FPS 3D low-poly com Three.js e servidor multiplayer via WebSocket.

## Requisitos
- Node.js 20 ou superior
- npm

## Executar localmente
1. Extraia o projeto.
2. Abra um terminal na pasta `classic-fps-browser`.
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
- Clique esquerdo: disparar
- R: recarregar
- Espaço: pular
- ESC: liberar o mouse

## Estado atual / limitações
- Arena simples com obstáculos, câmera em primeira pessoa, arma visual, HUD, munição e sincronização de jogadores.
- O servidor recebe posições e eventos de tiro. A validação de acertos ainda é propositalmente simples: o cliente informa o alvo atingido. Isso é adequado apenas para protótipo local, não para partidas competitivas.
- Próximas etapas recomendadas: hit detection no servidor, colisões reais, equipes, placar/rounds, interpolação de movimento, autenticação e proteção anti-cheat.
