/** Main time per player, in minutes, that a host may choose. */
export const MAIN_MINUTES = [5, 10, 20] as const;

/** Ranked games that end sooner do not change the ratings. */
export const MIN_RATED_PLIES = 10;
/** Rated games per day between the same two players. */
export const MAX_RATED_GAMES_PER_PAIR = 3;
