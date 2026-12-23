-- In dark chess red_id is the player who began, whatever colour the first flip gave them.
alter table matches
  add column variant text not null default 'xiangqi' check (variant in ('xiangqi', 'dark'));
