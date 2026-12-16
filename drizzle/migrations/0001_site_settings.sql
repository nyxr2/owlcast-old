-- Publicly readable branding settings; writes are performed only by the
-- server-side admin functions using the service role after role verification.
create table if not exists public.site_settings (
  key text primary key,
  value text not null default ''
);

alter table public.site_settings enable row level security;

drop policy if exists "Public can read site settings" on public.site_settings;
create policy "Public can read site settings"
  on public.site_settings for select
  to anon, authenticated
  using (true);

insert into public.site_settings (key, value)
values
  ('site_name', 'Nyxhost'),
  ('site_description', 'Discord campaign workspace'),
  ('currency', 'USD'),
  ('paid_enabled', 'false'),
  ('theme_color', '#3b82f6'),
  ('dashboard_display_url', 'nyxhost/dashboard')
on conflict (key) do nothing;
