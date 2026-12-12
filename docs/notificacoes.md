# Notificações: plano (ainda não implementado)

**Nesta versão a MEIva não pede permissão para notificar.** Nada no código chama
`Notification.requestPermission()`. Este é o plano para quando houver motivo.

## Quando pedir

Só quando a pessoa **anotar um fiado com data combinada** ("a Marta vai pagar dia
20"). É a primeira hora em que o aviso serve para algo que ela acabou de dizer.

1. A MEIva anota o fiado e pergunta na conversa: "Quer que eu avise no dia 20?",
   com [Quero] e [Agora não].
2. Só depois do toque em **Quero** aparece o pedido do celular. Nunca ao abrir o
   app, no login, no aceite ou nas boas-vindas.
3. "Agora não" não mostra o pedido do celular. A pergunta segue as mesmas regras
   das outras sugestões (`src/lib/habilidades/regras.ts`).
4. Se a pessoa negar no celular, não insistir: o navegador costuma não deixar pedir
   de novo. O fiado continua na tela Fiados.

## iPhone

O aviso só funciona com a MEIva **instalada na tela inicial**. No Safari comum, não
perguntar: oferecer antes o passo a passo de instalação.

## O que falta decidir

- A data combinada não existe no lançamento hoje: precisa de coluna e de migração.
- Onde guardar a inscrição de cada aparelho (tabela com RLS do dono, apagada com a
  conta) e quem dispara o envio no dia.
- O texto do aviso aparece na tela bloqueada: não mostrar nome do cliente nem valor.
- Um lugar em Mais para desligar, e a Política de Privacidade atualizada (versão
  nova, com aceite de novo).
