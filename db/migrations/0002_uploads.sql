-- 0002_uploads.sql — 保留上傳檔案的頁碼與段落索引。
alter table books add column if not exists source_type text not null default 'pdf';
alter table books add column if not exists paragraph_count int;

create table if not exists book_pages (
  id bigserial primary key,
  book_id uuid not null references books(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  page int not null,
  content text not null default '',
  paragraphs jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (book_id, page)
);
create index if not exists book_pages_book_idx on book_pages(book_id, page);

alter table chapters add column if not exists source_pages int[] not null default '{}';
alter table chunks add column if not exists page_start int;
alter table chunks add column if not exists page_end int;
alter table chunks add column if not exists paragraph_start int;
alter table chunks add column if not exists paragraph_end int;
