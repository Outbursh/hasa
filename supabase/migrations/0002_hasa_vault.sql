-- 0002 Hasa test-account vault (admin only).
-- Target: Supabase project ryanmyywhrcdgdbdzwup (shared with Chainage production). Chainage tables are not touched.
--
-- What it stores: logins of TEST accounts made through the normal sign-up page while "test capture" is on
-- in the admin's browser (any email, including random ones). Passwords are encrypted in that browser with the vault's public key before they
-- are sent; the database only ever holds ciphertext. The private key is itself encrypted with the admin's
-- vault password (PBKDF2 + AES-GCM), so nobody without that password can read an entry.
--
-- Safeguards in the database (not just the app):
--   * Only the vault owner (an admin) can read, edit or delete vault rows (RLS).
--   * Nobody can insert rows directly; capture goes through hasa_vault_capture(), which requires the secret
--     capture key that only the admin's browser holds (random, 2 hours, stored here only as a SHA-256 hash),
--     and only accepts an account created in the last 15 minutes. Students' devices never have the key.
--   * Optional capture formats (up to 10) narrow it further, with * as a wildcard for one or more characters,
--     e.g. sotoearl+*@gmail.com. Empty = any email. Each format needs a fixed domain and >= 3 fixed characters
--     before the @.
--   * hasa_vault_delete_account() deletes only accounts that are in the vault, are not admins, have no
--     Chainage profile and own no Hasa course.
--
-- Rollback (removes the vault and every saved entry; test accounts themselves stay):
--   drop function if exists public.hasa_vault_delete_account(uuid);
--   drop function if exists public.hasa_vault_capture(text, text, text, text);
--   drop function if exists public.hasa_vault_capture_info(text);
--   drop function if exists public.hasa_vault_email_ok(text, text[]);
--   drop function if exists public.hasa_vault_patterns_ok(text[]);
--   drop function if exists public.hasa_vault_pattern_ok(text);
--   drop function if exists public.hasa_is_vault_owner();
--   drop table if exists public.hasa_vault_entries;
--   drop table if exists public.hasa_vault_config;

-- A capture format: <local part with optional *>@<fixed domain>. * = one or more characters.
create or replace function public.hasa_vault_pattern_ok(p text) returns boolean
language sql immutable set search_path = public as $$
  select p is not null
     and length(p) between 6 and 120
     and p = lower(trim(p))
     and p ~ '^[a-z0-9._+*-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$'
     and length(replace(split_part(p, '@', 1), '*', '')) >= 3;
$$;
create or replace function public.hasa_vault_patterns_ok(ps text[]) returns boolean
language sql immutable set search_path = public as $$
  select ps is not null and cardinality(ps) <= 10
     and not exists (select 1 from unnest(ps) x where not public.hasa_vault_pattern_ok(x));
$$;

create table if not exists public.hasa_vault_config (
  id int primary key default 1 check (id = 1),
  owner_id uuid not null references public.hasa_profiles(id) on delete cascade,
  public_key text not null check (length(public_key) between 100 and 2000),
  enc_private_key text not null check (length(enc_private_key) between 100 and 5000),
  salt text not null check (length(salt) between 16 and 64),
  iv text not null check (length(iv) between 12 and 64),
  iterations int not null check (iterations between 100000 and 5000000),
  capture_patterns text[] not null default '{}' check (public.hasa_vault_patterns_ok(capture_patterns)),
  capture_token_hash text check (capture_token_hash is null or capture_token_hash ~ '^[0-9a-f]{64}$'),
  capture_expires_at timestamptz check (capture_expires_at is null or capture_expires_at <= now() + interval '3 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.hasa_vault_config enable row level security;

create table if not exists public.hasa_vault_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  email text not null,
  label text check (label is null or length(label) <= 200),
  wrapped_key text not null check (length(wrapped_key) <= 2000),
  iv text not null check (length(iv) <= 64),
  ciphertext text not null check (length(ciphertext) <= 4000),
  created_at timestamptz not null default now()
);
alter table public.hasa_vault_entries enable row level security;

create or replace function public.hasa_is_vault_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select public.hasa_is_admin()
     and exists (select 1 from public.hasa_vault_config where owner_id = auth.uid());
$$;

-- True when p_email matches one of the formats (* = one or more characters; everything else literal).
create or replace function public.hasa_vault_email_ok(p_email text, p_patterns text[]) returns boolean
language sql immutable set search_path = public as $$
  select p_email is not null and p_patterns is not null and exists (
    select 1 from unnest(p_patterns) x
    where lower(p_email) like replace(replace(replace(replace(lower(x), '\', '\\'), '%', '\%'), '_', '\_'), '*', '_%') escape '\'
  );
$$;

drop trigger if exists hasa_vault_config_touch on public.hasa_vault_config;
create trigger hasa_vault_config_touch before update on public.hasa_vault_config for each row execute function public.hasa_touch();

-- Config: only an admin creates it (as owner); only the owner reads/changes/removes it.
drop policy if exists hasa_vault_config_select on public.hasa_vault_config;
create policy hasa_vault_config_select on public.hasa_vault_config for select to authenticated
  using (owner_id = auth.uid() and public.hasa_is_admin());
drop policy if exists hasa_vault_config_insert on public.hasa_vault_config;
create policy hasa_vault_config_insert on public.hasa_vault_config for insert to authenticated
  with check (owner_id = auth.uid() and public.hasa_is_admin());
drop policy if exists hasa_vault_config_update on public.hasa_vault_config;
create policy hasa_vault_config_update on public.hasa_vault_config for update to authenticated
  using (owner_id = auth.uid() and public.hasa_is_admin()) with check (owner_id = auth.uid() and public.hasa_is_admin());
drop policy if exists hasa_vault_config_delete on public.hasa_vault_config;
create policy hasa_vault_config_delete on public.hasa_vault_config for delete to authenticated
  using (owner_id = auth.uid() and public.hasa_is_admin());

-- Entries: owner reads, relabels, removes. No insert policy: rows come only from hasa_vault_capture().
drop policy if exists hasa_vault_entries_select on public.hasa_vault_entries;
create policy hasa_vault_entries_select on public.hasa_vault_entries for select to authenticated using (public.hasa_is_vault_owner());
drop policy if exists hasa_vault_entries_update on public.hasa_vault_entries;
create policy hasa_vault_entries_update on public.hasa_vault_entries for update to authenticated
  using (public.hasa_is_vault_owner()) with check (public.hasa_is_vault_owner());
drop policy if exists hasa_vault_entries_delete on public.hasa_vault_entries;
create policy hasa_vault_entries_delete on public.hasa_vault_entries for delete to authenticated using (public.hasa_is_vault_owner());

revoke all on public.hasa_vault_config, public.hasa_vault_entries from anon;

-- Called by a sign-up page opened from the capture QR/link: returns what it needs to encrypt (public key, formats,
-- expiry) only when the key is right and not expired. The public key is not secret; the check just keeps the
-- vault's existence and formats private.
create or replace function public.hasa_vault_capture_info(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.hasa_vault_config;
begin
  if p_token is null or length(p_token) not between 32 and 128 then return null; end if;
  select * into c from public.hasa_vault_config where id = 1;
  if not found or c.capture_token_hash is null or c.capture_expires_at is null or c.capture_expires_at < now() then return null; end if;
  if encode(sha256(convert_to(p_token, 'UTF8')), 'hex') <> c.capture_token_hash then return null; end if;
  return jsonb_build_object('public_key', c.public_key, 'patterns', to_jsonb(c.capture_patterns), 'expires_at', c.capture_expires_at);
end $$;

-- Called by the sign-up page, as the brand-new account, right after sign-up while capture is on in the admin's browser.
create or replace function public.hasa_vault_capture(p_token text, p_wrapped_key text, p_iv text, p_ciphertext text) returns boolean
language plpgsql security definer set search_path = public as $$
declare c public.hasa_vault_config; v_email text; v_created timestamptz;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_token is null or length(p_token) not between 32 and 128
     or p_wrapped_key is null or p_iv is null or p_ciphertext is null
     or length(p_wrapped_key) > 2000 or length(p_iv) > 64 or length(p_ciphertext) > 4000 then
    raise exception 'invalid_payload';
  end if;
  select * into c from public.hasa_vault_config where id = 1;
  if not found or c.capture_token_hash is null or c.capture_expires_at is null or c.capture_expires_at < now() then return false; end if;
  if encode(sha256(convert_to(p_token, 'UTF8')), 'hex') <> c.capture_token_hash then return false; end if;
  select email, created_at into v_email, v_created from auth.users where id = auth.uid();
  if v_created < now() - interval '15 minutes' then return false; end if;
  if cardinality(c.capture_patterns) > 0 and not public.hasa_vault_email_ok(v_email, c.capture_patterns) then return false; end if;
  insert into public.hasa_vault_entries (user_id, email, wrapped_key, iv, ciphertext)
  values (auth.uid(), lower(v_email), p_wrapped_key, p_iv, p_ciphertext)
  on conflict (user_id) do nothing;
  return found;
end $$;

create or replace function public.hasa_vault_delete_account(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.hasa_is_vault_owner() then raise exception 'not_allowed'; end if;
  if p_user = auth.uid() then raise exception 'not_allowed'; end if;
  if not exists (select 1 from public.hasa_vault_entries where user_id = p_user) then raise exception 'not_in_vault'; end if;
  if exists (select 1 from public.hasa_profiles where id = p_user and platform_role = 'admin') then raise exception 'not_a_test_account'; end if;
  if exists (select 1 from public.profiles where id = p_user) then raise exception 'has_chainage_profile'; end if;
  if exists (select 1 from public.hasa_courses where owner_id = p_user) then raise exception 'owns_courses'; end if;
  update public.hasa_teacher_requests set decided_by = null where decided_by = p_user;
  delete from auth.users where id = p_user;
end $$;

revoke all on function public.hasa_vault_capture(text, text, text, text) from public, anon;
revoke all on function public.hasa_vault_delete_account(uuid) from public, anon;
revoke all on function public.hasa_is_vault_owner() from public, anon;
grant execute on function public.hasa_vault_capture(text, text, text, text) to authenticated;
revoke all on function public.hasa_vault_capture_info(text) from public;
grant execute on function public.hasa_vault_capture_info(text) to anon, authenticated;
grant execute on function public.hasa_vault_delete_account(uuid) to authenticated;
grant execute on function public.hasa_is_vault_owner() to authenticated;
