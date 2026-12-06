# Haunted Kart

Jogo de corrida 3D para navegador, com seis monstros, três voltas no Cemitério da Colina Torta e interface em português.

A pista tem apenas uma reta longa de largada e chegada; o restante é cheio de curvas. As faixas de impulso ficam só nessa reta. Os gráficos são nítidos (sem pixelização de propósito).

## Controles da corrida

- **Seta para cima / W:** acelerar.
- **Seta para baixo / S:** frear; segure parado para dar ré.
- **Setas esquerda/direita / A e D:** virar manualmente.
- **Shift / Z / X:** pular e derrapar; solte para ativar o miniturbo.
- **Espaço:** usar o poder sorteado.
- **Esc / P:** pausar.

O kart do jogador não se alinha automaticamente às curvas: a direção muda somente com o volante e a derrapagem iniciada pelo jogador. O contato com trilhos e outros karts reduz o impulso e separa os corpos sem girar o kart por você.

Cada corrida tem três voltas, e a tela de resultados só abre depois que os seis corredores terminam. Se você chegar antes, pode continuar pilotando; o painel mostra “Chegou em Xº!” e quem já cruzou a linha. A pausa continua valendo enquanto a prova não acaba. Passar por um posto de controle junto ao meio-fio ou ao trilho também vale; se o progresso ficar preso, o kart é recolocado um pouco antes do próximo posto. Se algum kart ficar parado ou sem avançar na prova, ele é recolocado na pista. Como limite de segurança, se ainda houver corredores na pista 60 segundos após a chegada do líder, as posições restantes são estimadas pelo progresso.

## Controles dos menus

- **Título:** o foco começa em **Jogar**; use ↑/↓ para percorrer as ações e opções. Em uma opção, ←/→ altera o valor e ↑/↓ sai dela. Enter ou Espaço em Jogar abre a escolha de personagem.
- **Personagem:** o foco começa em **Correr**; as setas laterais escolhem o monstro, ↑/↓ mudam o foco (incluindo as configurações) e Enter/Espaço inicia a corrida.
- **Pausa e resultados:** ↑/↓ percorrem as ações, Enter/Espaço confirma e o foco começa em **Continuar** ou **Correr de novo**.
- **Esc:** voltar ou fechar a tela atual.

## Opções

- **Dificuldade dos adversários:** Normal (padrão) ou Berserk (nível difícil).
- **Velocidade do motor:** Normal ou Turbo, independente da dificuldade. Vale para todos os karts.

O áudio é criado por síntese no navegador e começa após a primeira interação. Os níveis de música e efeitos, incluindo o motor, seguem os controles de volume e o botão de silêncio.

## Desenvolvimento

```bash
npm install
npm test
npm run build
npm run dev
```
