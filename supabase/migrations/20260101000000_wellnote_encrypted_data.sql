create table if not exists public.wellnote_vault (
  user_id uuid primary key references auth.users (id) on delete cascade,
  password_salt text not null,
  password_iv text not null,
  password_wrapped_key text not null,
  recovery_iv text not null,
  recovery_wrapped_key text not null,
  openai_key_iv text,
  openai_key_ciphertext text,
  updated_at timestamptz not null default now()
);

create table if not exists public.wellnote_entries (
  id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  iv text not null,
  ciphertext text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists wellnote_entries_user_date_idx
  on public.wellnote_entries (user_id, updated_at desc);

alter table public.wellnote_vault enable row level security;
alter table public.wellnote_entries enable row level security;

drop policy if exists "Users manage their own encrypted vault" on public.wellnote_vault;
create policy "Users manage their own encrypted vault"
  on public.wellnote_vault
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage their own encrypted entries" on public.wellnote_entries;
create policy "Users manage their own encrypted entries"
  on public.wellnote_entries
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on public.wellnote_vault from anon, authenticated;
revoke all on public.wellnote_entries from anon, authenticated;
grant select, insert, update, delete on public.wellnote_vault to authenticated;
grant select, insert, update, delete on public.wellnote_entries to authenticated;
