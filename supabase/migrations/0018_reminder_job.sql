-- Morning and evening reminders: every 30 minutes the database calls the app's reminder
-- sender (/api/cron/reminders). The app then sends each salesperson whose reminder time has
-- come up their one reminder; each person gets at most one morning and one evening a day.
-- Safe to run again.
--
-- ONE-TIME SETUP, run separately in the SQL Editor (kept out of this file so the secret
-- never goes into git):
--   select vault.create_secret('https://YOUR-LIVE-SITE', 'site_url');
--   select vault.create_secret('<the CRON_SECRET value set in Vercel>', 'cron_secret');
-- Until both exist, the job runs but does nothing.
-- If either line fails, turn on "Vault" under Supabase -> Integrations and run it again.

create extension if not exists pg_net;   -- lets the database make web requests
create extension if not exists pg_cron;  -- schedules (also used by 0017)

create or replace function public.ping_reminders()
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'site_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'cron_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  perform net.http_get(
    url := rtrim(v_url, '/') || '/api/cron/reminders',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 30000
  );
end $$;
revoke execute on function public.ping_reminders() from anon, authenticated, public;

-- Every 30 minutes, on the hour and half hour.
select cron.schedule('send-reminders', '*/30 * * * *', $$select public.ping_reminders()$$);
