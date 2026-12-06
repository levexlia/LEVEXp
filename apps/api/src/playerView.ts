import { photosEnabled } from "./photos.js";
import { listKeptMarks, slotsOpenedCount, todayAwards, type PlayerView } from "./store.js";

export type PlayerAnswer = PlayerView & {
  /** Today's XP count by the daily rules (R-XP-6/7), player day in Asia/Jerusalem. */
  today: ReturnType<typeof todayAwards>;
  /**
   * Mirrors {@link photosEnabled}. The page shows selfie and photo-upload controls only when this is true.
   * Missing or false means the teen default: those controls stay hidden.
   */
  photos: boolean;
  keptMarks: string[];
  slotsOpened: number;
};

/**
 * Every route that answers with the player sends the same shape as GET /player, including today's XP count.
 * Days with marks are not a stored field: the page counts them from goal history.
 */
export function playerView(player: PlayerView): PlayerAnswer {
  return {
    ...player,
    today: todayAwards(),
    photos: photosEnabled(),
    keptMarks: [...listKeptMarks()],
    slotsOpened: slotsOpenedCount(),
  };
}
