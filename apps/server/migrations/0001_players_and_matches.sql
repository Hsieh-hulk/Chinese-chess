create table players (
  id uuid primary key,
  name text not null,
  google_sub text unique,
  rating integer not null default 1200,
  wins integer not null default 0,
  losses integer not null default 0,
  draws integer not null default 0,
  created_at timestamptz not null default now()
);

create table matches (
  seq bigint generated always as identity primary key,
  id uuid not null unique,
  ranked boolean not null,
  red_id uuid not null references players (id),
  black_id uuid not null references players (id),
  red_name text not null,
  black_name text not null,
  red_rating integer not null,
  black_rating integer not null,
  -- Null when the match did not count towards the ratings.
  red_change integer,
  black_change integer,
  winner text check (winner in ('red', 'black')),
  reason text not null,
  moves text[] not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  check (red_id <> black_id)
);

create index matches_red_idx on matches (red_id, seq desc);
create index matches_black_idx on matches (black_id, seq desc);

-- Only the server, which owns the tables, may read or write. Without policies this shuts out
-- the public roles that Supabase exposes through its API.
alter table players enable row level security;
alter table matches enable row level security;
