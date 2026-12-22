alter table matches
  add column think_ms integer[] not null default '{}',
  add column red_flagged boolean not null default false,
  add column black_flagged boolean not null default false;

create index matches_flagged_idx on matches (seq desc) where red_flagged or black_flagged;
