# Backend do resumo diário — Dux Jurídico

- `functions/resumo-diario/index.ts` — Edge Function (Deno) que lê o
  Firestore com conta de serviço e envia pelo Resend.
- `agendamento-resumo-diario.sql` — pg_cron de hora em hora chamando a função.

Passo a passo de ativação, limites gratuitos e secrets:
ver `12-notificacoes-email.md` na pasta de entregáveis do projeto.
Nenhuma chave secreta mora neste repositório nem no front.
