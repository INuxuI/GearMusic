export interface PinnedItem {
  kind: "track" | "playlist";
  title: string;
  subtitle?: string;
  coverUrl?: string;
  id?: string;
}

export interface GearMusicProfile {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  banner_url: string;
  avatar_url: string;
  links: { label: string; url: string }[];
  top_artists: string[];
  updated_at: string;
}

export interface ListeningStatus {
  user_id: string;
  track_title: string;
  track_artist: string;
  track_cover: string;
  /** No longer published; kept optional for rows written by older builds. */
  context?: string;
  is_playing: boolean;
  position_ms: number;
  duration_ms: number;
  /** No longer published; kept optional for rows written by older builds. */
  jam_code?: string | null;
  updated_at: string;
}

export interface Compatibility {
  friendId: string;
  friendName: string;
  percent: number;
  sharedArtists: string[];
}
