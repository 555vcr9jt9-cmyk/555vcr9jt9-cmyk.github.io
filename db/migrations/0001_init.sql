-- 0001_init.sql — MVP schema for the traditional-Chinese book knowledge base.
create extension if not exists vector;
create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  name text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions(user_id);

create table if not exists books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  author text,
  edition text,
  toc text,
  page_count int,
  status text not null default 'empty' check (status in ('empty', 'parsing', 'ready', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists books_user_idx on books(user_id, updated_at desc);

create table if not exists book_files (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references books(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  storage_key text not null,
  mime text,
  size bigint,
  sha256 text,
  created_at timestamptz not null default now()
);

create table if not exists chapters (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references books(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  idx int not null,
  title text not null default '',
  content text not null default '',
  page_start int,
  page_end int,
  created_at timestamptz not null default now(),
  unique (book_id, idx)
);
create index if not exists chapters_book_idx on chapters(book_id, idx);

create table if not exists note_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  content text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  book_id uuid not null references books(id) on delete cascade,
  chapter_id uuid references chapters(id) on delete set null,
  template_id uuid references note_templates(id) on delete set null,
  quote text not null default '',
  body text not null default '',
  page int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notes_book_idx on notes(user_id, book_id, created_at desc);

-- Migrated TCM domain tables, kept in parity with the legacy Supabase project.
create table if not exists knowledge_cards (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  card_type text not null check (card_type in (
    'disease', 'syndrome', 'method', 'formula',
    'acupoint', 'technique', 'case', 'theory'
  )),
  name text not null,
  aliases text[] not null default '{}',
  body text,
  attributes jsonb not null default '{}'::jsonb,
  chapter_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists knowledge_cards_user_idx on knowledge_cards(user_id, card_type, name);

create table if not exists card_note_links (
  card_id uuid not null references knowledge_cards(id) on delete cascade,
  note_id uuid not null references notes(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  primary key (card_id, note_id)
);

create table if not exists card_relations (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  from_card_id uuid not null references knowledge_cards(id) on delete cascade,
  relation_type text not null,
  to_card_id uuid not null references knowledge_cards(id) on delete cascade,
  note text,
  note_id uuid references notes(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists card_relations_from_idx on card_relations(user_id, from_card_id);

create table if not exists technique_points (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  card_id uuid not null references knowledge_cards(id) on delete cascade,
  acupoint_name text not null,
  side text not null default 'both' check (side in ('left', 'right', 'both', 'none')),
  seq int not null default 1,
  detail text,
  is_required boolean not null default true,
  addon_condition text,
  original_text text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists technique_points_card_idx on technique_points(user_id, card_id, seq);

create table if not exists chunks (
  id bigserial primary key,
  book_id uuid not null references books(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  chapter_id uuid references chapters(id) on delete cascade,
  idx int not null default 0,
  content text not null,
  embedding vector(384) not null,
  created_at timestamptz not null default now()
);
create index if not exists chunks_book_idx on chunks(user_id, book_id, idx);
create index if not exists chunks_embedding_idx on chunks
  using hnsw (embedding vector_cosine_ops);

create table if not exists shares (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  user_id uuid not null references users(id) on delete cascade,
  book_id uuid not null references books(id) on delete cascade,
  scope text not null default 'read' check (scope in ('read')),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists shares_token_idx on shares(token);

create table if not exists quota_usage (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null,
  amount int not null default 1,
  ref text,
  created_at timestamptz not null default now()
);
create index if not exists quota_usage_idx on quota_usage(user_id, kind, created_at desc);

create table if not exists llm_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  book_id uuid not null references books(id) on delete cascade,
  question text not null,
  answer text not null,
  citations jsonb not null default '[]'::jsonb,
  model text not null default '',
  grounded boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function touch_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

do $$
declare
  t text;
begin
  foreach t in array array['books', 'notes', 'knowledge_cards', 'technique_points']
  loop
    execute format('drop trigger if exists %I_touch on %I', t, t);
    execute format(
      'create trigger %I_touch before update on %I for each row execute function touch_updated_at()',
      t, t
    );
  end loop;
end $$;
