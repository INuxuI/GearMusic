import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { LuArrowDownNarrowWide, LuArrowUpNarrowWide } from "react-icons/lu";
import Button from "@/shared/ui/Button";
import {
  DropdownMenu,
  HERO_BUTTON_CLASS,
  HERO_GLASS_BUTTON_CLASS,
} from "@/shared/ui";
import { useTranslation } from "@/languages";

export type TrackSortOption =
  "default" | "youtube" | "manual" | "added" | "title" | "duration";

export const TRACK_SORT_OPTIONS: TrackSortOption[] = [
  "default",
  "youtube",
  "manual",
  "added",
  "title",
  "duration",
];

interface SortableTrack {
  title: string;
  durationMs: number;
  addedAt?: string;
}

function addedTime(track: SortableTrack): number {
  const time = track.addedAt ? Date.parse(track.addedAt) : NaN;
  return Number.isNaN(time) ? -Infinity : time;
}

/**
 * Menu entries for a list. "Default" already shows the source (YouTube) order,
 * so the separate "YouTube order" entry is only offered to callers that can
 * actually fetch it from YouTube (Liked Music passes it as an extra).
 */
export function sortOptionsFor(
  tracks: SortableTrack[],
  extraOptions: TrackSortOption[] = [],
): TrackSortOption[] {
  const hasDates = tracks.some(
    (track) => !Number.isNaN(Date.parse(track.addedAt ?? "")),
  );
  const wantsYoutube = extraOptions.includes("youtube");
  return TRACK_SORT_OPTIONS.filter((option) => {
    if (option === "added") return hasDates;
    if (option === "youtube") return wantsYoutube;
    return true;
  });
}

/** Options whose order can be flipped by selecting them a second time. */
export function isDirectionalSort(option: TrackSortOption): boolean {
  return option === "added" || option === "title" || option === "duration";
}

/** Stable sort; "default" keeps the source order untouched. */
export function sortTracks<T extends SortableTrack>(
  tracks: T[],
  option: TrackSortOption,
  reversed = false,
): T[] {
  if (option === "default" || option === "youtube" || option === "manual") {
    return tracks;
  }
  const indexed = tracks.map((track, index) => ({ track, index }));
  indexed.sort((a, b) => {
    let diff = 0;
    if (option === "title") {
      diff = a.track.title.localeCompare(b.track.title, undefined, {
        sensitivity: "base",
        numeric: true,
      });
    } else if (option === "duration") {
      diff = (a.track.durationMs || 0) - (b.track.durationMs || 0);
    } else if (option === "added") {
      const a1 = addedTime(a.track);
      const b1 = addedTime(b.track);
      // Tracks without a date stay at the end in both directions.
      if (a1 === -Infinity && b1 !== -Infinity) return 1;
      if (b1 === -Infinity && a1 !== -Infinity) return -1;
      diff = a1 === b1 ? 0 : b1 > a1 ? 1 : -1;
    }
    if (diff !== 0) return reversed ? -diff : diff;
    return a.index - b.index;
  });
  return indexed.map((entry) => entry.track);
}

export interface TrackSortState<T> {
  option: TrackSortOption;
  options: TrackSortOption[];
  /** true when the selected option starts from the other end of the list. */
  reversed: boolean;
  setOption: (option: TrackSortOption) => void;
  sorted: T[];
}

interface TrackSortSelection {
  option: TrackSortOption;
  reversed: boolean;
}

/** Sort state for a track list; resets to "default" when `key` changes (another playlist/album). */
export function useTrackSort<T extends SortableTrack>(
  tracks: T[],
  key: string | null | undefined,
  extraOptions: TrackSortOption[] = [],
): TrackSortState<T> {
  const [selection, setSelection] = useState<TrackSortSelection>({
    option: "default",
    reversed: false,
  });

  useEffect(() => {
    setSelection({ option: "default", reversed: false });
  }, [key]);

  // Selecting the active option again flips the order (start ↔ end); picking a
  // different option always starts from its natural direction.
  const setOption = useCallback((option: TrackSortOption) => {
    setSelection((previous) =>
      previous.option === option
        ? {
            option,
            reversed: isDirectionalSort(option)
              ? !previous.reversed
              : previous.reversed,
          }
        : { option, reversed: false },
    );
  }, []);

  const sorted = useMemo(
    () => sortTracks(tracks, selection.option, selection.reversed),
    [tracks, selection.option, selection.reversed],
  );
  const options = useMemo(() => {
    // Keep the canonical menu order; only append caller extras that the base
    // list does not already provide, and never render an option twice.
    const base = sortOptionsFor(tracks, extraOptions);
    const extras = extraOptions.filter((option) => !base.includes(option));
    return [...base, ...extras];
  }, [tracks, extraOptions]);

  return {
    option: selection.option,
    options,
    reversed: selection.reversed,
    setOption,
    sorted,
  };
}

interface TrackSortMenuProps {
  sort: TrackSortState<unknown>;
  disabled?: boolean;
}

export const TrackSortMenu = memo(function TrackSortMenu({
  sort,
  disabled,
}: TrackSortMenuProps) {
  const { t } = useTranslation();

  const labels: Record<TrackSortOption, string> = {
    default: t("track_sort.default"),
    youtube: t("track_sort.youtube"),
    manual: t("track_sort.manual"),
    added: t("track_sort.added") || "By date added",
    title: t("track_sort.title"),
    duration: t("track_sort.duration"),
  };

  // Selecting the active option again flips the list, so the label must show
  // the order that is actually in effect.
  const reversedLabels: Partial<Record<TrackSortOption, string>> = {
    added: t("track_sort.added_desc"),
    title: t("track_sort.title_desc"),
    duration: t("track_sort.duration_desc"),
  };

  return (
    <DropdownMenu
      align="end"
      trigger={
        <Button
          variant="secondary"
          disabled={disabled}
          className={`${HERO_BUTTON_CLASS} ${HERO_GLASS_BUTTON_CLASS} !w-[52px] !p-0 text-text-primary`}
          title={t("track_sort.label")}
          aria-label={t("track_sort.label")}
        >
          {sort.reversed ? (
            <LuArrowDownNarrowWide size={18} />
          ) : (
            <LuArrowUpNarrowWide size={18} />
          )}
        </Button>
      }
      items={sort.options.map((option) => ({
        id: option,
        label:
          sort.reversed && sort.option === option
            ? (reversedLabels[option] ?? labels[option])
            : labels[option],
        active: sort.option === option,
        onClick: () => sort.setOption(option),
      }))}
    />
  );
});

export default TrackSortMenu;
