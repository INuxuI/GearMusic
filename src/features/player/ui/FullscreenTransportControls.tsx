import {
  SkipNext,
  SkipPrevious,
  Repeat,
  RepeatOne,
  Shuffle,
} from "@solar-icons/react";
import { PlayerMorphIcon, ICON_PLAY, ICON_PAUSE } from "./morphPlayerIcons";
import { usePlayerState } from "../hooks/usePlayerState";
import { playerEngine } from "../engine/playerEngine";
import { isRadioContext, nextPlaybackMode } from "../engine/radioMode";
import { useTranslation } from "@/languages";
import { cn } from "@/shared/lib";
import { useRoomControl, useRoomPermissions } from "@/features/listenTogether";

const iconButtonClass =
  "inline-flex h-[36px] w-[36px] items-center justify-center text-white opacity-80 transition-all duration-150 ease-out hover:opacity-100 active:scale-[0.94] shrink-0 border-none bg-transparent cursor-pointer";

interface PlayPauseIconProps {
  status: string;
}

function PlayPauseIcon({ status }: PlayPauseIconProps) {
  const loading = status === "loading";
  const playing = status === "playing";
  return (
    <span className="relative flex h-[30px] w-[30px] items-center justify-center">
      <span
        className={cn(
          "absolute inset-0 flex items-center justify-center transition-transform",
          loading && "opacity-0",
          !playing && "translate-x-[2px]",
        )}
      >
        <PlayerMorphIcon icon={playing ? ICON_PAUSE : ICON_PLAY} size={30} />
      </span>
      {loading && (
        <span
          className="absolute h-[24px] w-[24px] animate-spin rounded-full border-[2px] border-current border-t-transparent"
          aria-label="Loading playback"
        />
      )}
    </span>
  );
}

export function FullscreenTransportControls() {
  const player = usePlayerState();
  const { t } = useTranslation();
  const roomControl = useRoomControl();
  const roomPerms = useRoomPermissions();
  const combinedLabel = player.shuffle
    ? t("player.shuffle_on")
    : t(`player.repeat_${player.repeat}`);
  const combinedActive = player.shuffle || player.repeat !== "off";

  return (
    <div className="flex w-full items-center justify-center gap-[18px]">
      <button
        type="button"
        aria-label={combinedLabel}
        title={combinedLabel}
        onClick={() => {
          const next = nextPlaybackMode(
            player.shuffle,
            player.repeat,
            isRadioContext(player.playbackContext),
          );
          playerEngine.setShuffle(next.shuffle);
          playerEngine.setRepeat(next.repeat);
        }}
        className={cn(
          iconButtonClass,
          combinedActive ? "!opacity-100" : "!opacity-60",
        )}
      >
        {player.shuffle ? (
          <Shuffle size={24} weight="Outline" />
        ) : player.repeat === "one" ? (
          <RepeatOne size={24} />
        ) : (
          <Repeat size={24} />
        )}
      </button>

      <button
        type="button"
        aria-label="Previous track"
        disabled={!roomPerms.skipPrevious}
        onClick={() =>
          roomControl("skipPrevious", () => void playerEngine.skipPrevious())
        }
        className={cn(
          iconButtonClass,
          "disabled:cursor-not-allowed disabled:opacity-30",
        )}
      >
        <SkipPrevious size={22} weight="Bold" />
      </button>

      <button
        type="button"
        aria-label={player.status === "playing" ? "Pause" : "Play"}
        disabled={!roomPerms.playPause}
        onClick={() =>
          roomControl("togglePlay", () => void playerEngine.togglePlayPause())
        }
        className={cn(
          iconButtonClass,
          "h-[44px] w-[44px] opacity-95 disabled:cursor-not-allowed disabled:opacity-40",
        )}
      >
        <PlayPauseIcon status={player.status} />
      </button>

      <button
        type="button"
        aria-label="Next track"
        disabled={!roomPerms.skipNext}
        onClick={() =>
          roomControl("skipNext", () => void playerEngine.skipNext())
        }
        className={cn(
          iconButtonClass,
          "disabled:cursor-not-allowed disabled:opacity-30",
        )}
      >
        <SkipNext size={22} weight="Bold" />
      </button>
    </div>
  );
}
