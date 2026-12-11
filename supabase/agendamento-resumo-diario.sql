-- Dux Jurídico — agendamento do resumo diário (Supabase pg_cron + pg_net)
-- Rodar UMA vez no SQL Editor do Supabase, depois de:
--   1. publicar a Edge Function resumo-diario;
--   2. cadastrar os secrets (RESEND_API_KEY, FIREBASE_SERVICE_ACCOUNT_JSON,
--      FIREBASE_API_KEY, CRON_SECRET);
--   3. trocar <CRON_SECRET> abaixo pelo mesmo valor do secret CRON_SECRET.
-- A função roda de hora em hora e só envia para quem escolheu aquela hora
-- no fuso America/Sao_Paulo (padrão 08:00). pg_cron usa UTC: como a função
-- confere a hora de São Paulo, o agendamento de hora em hora dispensa
-- conversão e sobrevive a mudança de fuso.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'dux-resumo-diario',
  '0 * * * *',
  $$
  select net.http_post(
    url := 'https://qrgnlfgzdldrlsqauvph.supabase.co/functions/v1/resumo-diario',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', '<CRON_SECRET>'
    ),
    body := jsonb_build_object('acao', 'cron')
  );
  $$
);

-- Para conferir:  select * from cron.job;
-- Para remover:   select cron.unschedule('dux-resumo-diario');
