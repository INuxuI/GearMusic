export function topArtists(
  stats: Record<string, { artist: string; plays: number }>,
): string[] {
  const counts = new Map<string, number>();
  Object.values(stats).forEach((s) => {
    if (!s || typeof s.artist !== "string") return;
    s.artist.split(",").forEach((name) => {
      const key = name.trim().toLowerCase();
      if (key) counts.set(key, (counts.get(key) ?? 0) + (Number(s.plays) || 0));
    });
  });
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([name]) => name);
}
