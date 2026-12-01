# Modelo do e-mail com o código

Para colar em Supabase → Authentication → Emails → Templates → **Magic Link**
(o código de 6 dígitos usa este modelo). Só vale quando a entrada por e-mail
estiver ligada (`MEIVA_LOGIN_EMAIL=1`; ver [configuracao.md](configuracao.md)).

`{{ .Token }}` é trocado pelo código. Não use `{{ .ConfirmationURL }}`: a MEIva
entra com o código, não com link.

## Assunto

```
Seu código da MEIva: {{ .Token }}
```

## Corpo (HTML)

```html
<div style="font-family: Arial, Helvetica, sans-serif; font-size: 18px; line-height: 1.5; color: #1b2422; max-width: 480px;">
  <p>Olá!</p>
  <p>Este é o seu código para entrar na MEIva:</p>
  <p style="font-size: 36px; font-weight: bold; letter-spacing: 8px; margin: 24px 0; color: #0d5c57;">{{ .Token }}</p>
  <p>Digite esse código na tela da MEIva. Ele vale por 10 minutos.</p>
  <p>Se você não pediu para entrar, pode ignorar este e-mail. Ninguém entra na sua conta sem o código.</p>
  <p style="color: #4a5552;">MEIva: o caixa do seu negócio numa conversa.</p>
</div>
```

Notas:

- Texto grande (18px, código em 36px) e contraste alto, pelo mesmo motivo do
  app: muita gente vai ler no celular, sem óculos.
- O assunto já traz o código: no celular, dá para ler na notificação sem abrir
  o e-mail.
- Sem imagens e sem botão: alguns leitores de e-mail bloqueiam imagens, e o
  botão não teria para onde ir.
