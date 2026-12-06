import { describe, expect, it } from "vitest";
import { bucketedCoverSize, parseSizesPx, sizedCoverUrl } from "./coverSize";

describe("bucketedCoverSize", () => {
  it("rounds up to the next bucket and caps the DPR at 2", () => {
    expect(bucketedCoverSize(38, 1)).toBe(64);
    expect(bucketedCoverSize(38, 2)).toBe(96);
    expect(bucketedCoverSize(175, 1)).toBe(192);
    expect(bucketedCoverSize(175, 1.5)).toBe(384);
    expect(bucketedCoverSize(175, 3)).toBe(384);
    expect(bucketedCoverSize(2000, 2)).toBe(1024);
  });
});

describe("parseSizesPx", () => {
  it("reads the desktop default from the sizes attribute", () => {
    expect(parseSizesPx("175px")).toBe(175);
    expect(
      parseSizesPx(
        "(max-width: 768px) 50vw, (max-width: 1200px) 25vw, 16vw",
        1100,
      ),
    ).toBe(176);
    expect(parseSizesPx("100vw", 1100)).toBe(1100);
    expect(parseSizesPx("min(90vw, 90vh)", 1100, 800)).toBe(720);
    expect(parseSizesPx(undefined)).toBeUndefined();
  });
});

describe("sizedCoverUrl", () => {
  it("downsizes YouTube 4:3 thumbnails without changing their family", () => {
    expect(
      sizedCoverUrl("https://i.ytimg.com/vi/abc/hqdefault.jpg", 38, 1),
    ).toBe("https://i.ytimg.com/vi/abc/default.jpg");
    expect(
      sizedCoverUrl("https://i.ytimg.com/vi/abc/hqdefault.jpg", 38, 2),
    ).toBe("https://i.ytimg.com/vi/abc/default.jpg");
    expect(
      sizedCoverUrl("https://i.ytimg.com/vi/abc/sddefault.jpg", 175, 1),
    ).toBe("https://i.ytimg.com/vi/abc/hqdefault.jpg");
    expect(
      sizedCoverUrl("https://i.ytimg.com/vi/abc/hqdefault.jpg?sqp=abc", 38, 1),
    ).toBe("https://i.ytimg.com/vi/abc/default.jpg?sqp=abc");
  });

  it("never upscales a YouTube thumbnail or swaps its aspect ratio", () => {
    expect(
      sizedCoverUrl("https://i.ytimg.com/vi/abc/hqdefault.jpg", 175, 1),
    ).toBe("https://i.ytimg.com/vi/abc/hqdefault.jpg");
    expect(
      sizedCoverUrl("https://i.ytimg.com/vi/abc/hqdefault.jpg", 600, 1),
    ).toBe("https://i.ytimg.com/vi/abc/hqdefault.jpg");
    expect(
      sizedCoverUrl("https://i.ytimg.com/vi/abc/sddefault.jpg", 400, 1),
    ).toBe("https://i.ytimg.com/vi/abc/sddefault.jpg");
    expect(sizedCoverUrl("https://i.ytimg.com/vi/abc/hq1.jpg", 38, 1)).toBe(
      "https://i.ytimg.com/vi/abc/hq1.jpg",
    );
  });

  it("downsizes 16:9 YouTube thumbnails to mqdefault", () => {
    expect(sizedCoverUrl("https://i.ytimg.com/vi/abc/hq720.jpg", 38, 1)).toBe(
      "https://i.ytimg.com/vi/abc/mqdefault.jpg",
    );
    expect(
      sizedCoverUrl("https://i.ytimg.com/vi/abc/maxresdefault.jpg", 175, 1),
    ).toBe("https://i.ytimg.com/vi/abc/mqdefault.jpg");
    expect(
      sizedCoverUrl("https://img.youtube.com/vi/abc/hq720.jpg", 38, 1),
    ).toBe("https://img.youtube.com/vi/abc/mqdefault.jpg");
  });

  it("downsizes Google square artwork with a crop suffix", () => {
    expect(
      sizedCoverUrl(
        "https://yt3.googleusercontent.com/abc=w512-h512-l90-rj",
        38,
        1,
      ),
    ).toBe("https://yt3.googleusercontent.com/abc=s64-c");
    expect(
      sizedCoverUrl("https://yt3.googleusercontent.com/abc=s512", 175, 2),
    ).toBe("https://yt3.googleusercontent.com/abc=s384-c");
  });

  it("preserves the aspect ratio of non-square Google artwork", () => {
    expect(
      sizedCoverUrl(
        "https://yt3.googleusercontent.com/banner=w1200-h630-p-k-no",
        175,
        1,
      ),
    ).toBe("https://yt3.googleusercontent.com/banner=w366-h192");
    expect(
      sizedCoverUrl(
        "https://yt3.googleusercontent.com/banner=w1200-h630-p-k-no",
        1100,
        1,
      ),
    ).toBe("https://yt3.googleusercontent.com/banner=w1200-h630-p-k-no");
  });

  it("downsizes SoundCloud artwork to the nearest standard size", () => {
    expect(
      sizedCoverUrl("https://i1.sndcdn.com/artworks-abc-t500x500.jpg", 38, 1),
    ).toBe("https://i1.sndcdn.com/artworks-abc-t80x80.jpg");
    expect(
      sizedCoverUrl("https://i1.sndcdn.com/artworks-abc-t500x500.jpg", 175, 1),
    ).toBe("https://i1.sndcdn.com/artworks-abc-t200x200.jpg");
    expect(
      sizedCoverUrl("https://i1.sndcdn.com/artworks-abc-t500x500.jpg", 40, 2),
    ).toBe("https://i1.sndcdn.com/artworks-abc-t120x120.jpg");
  });

  it("never requests the missing SoundCloud 100x100 variant", () => {
    // SoundCloud answers 404 for `-t100x100` artwork even though the other
    // standard variants resolve. The 96 bucket (96 CSS px at DPR 1) used to
    // round up to that missing size.
    expect(
      sizedCoverUrl("https://i1.sndcdn.com/artworks-abc-t500x500.jpg", 96, 1),
    ).toBe("https://i1.sndcdn.com/artworks-abc-t120x120.jpg");
    expect(
      sizedCoverUrl("https://i1.sndcdn.com/artworks-abc-t500x500.jpg", 48, 2),
    ).toBe("https://i1.sndcdn.com/artworks-abc-t120x120.jpg");
  });

  it("repairs a SoundCloud source that points at the missing 100x100 variant", () => {
    expect(
      sizedCoverUrl("https://i1.sndcdn.com/artworks-abc-t100x100.jpg", 38, 1),
    ).toBe("https://i1.sndcdn.com/artworks-abc-t80x80.jpg");
    expect(
      sizedCoverUrl("https://i1.sndcdn.com/artworks-abc-t100x100.jpg", 150, 1),
    ).toBe("https://i1.sndcdn.com/artworks-abc-t120x120.jpg");
  });

  it("never upscales SoundCloud artwork", () => {
    expect(
      sizedCoverUrl("https://i1.sndcdn.com/artworks-abc-t500x500.jpg", 600, 1),
    ).toBe("https://i1.sndcdn.com/artworks-abc-t500x500.jpg");
    expect(
      sizedCoverUrl("https://i1.sndcdn.com/artworks-abc-t120x120.jpg", 175, 1),
    ).toBe("https://i1.sndcdn.com/artworks-abc-t120x120.jpg");
  });

  it("adjusts the cover proxy query without upscaling", () => {
    expect(
      sizedCoverUrl("https://covers.tryliner.fun/c/token?size=1024", 38, 1),
    ).toBe("https://covers.tryliner.fun/c/token?size=64");
    expect(
      sizedCoverUrl("https://covers.tryliner.fun/c/token?size=1024", 175, 2),
    ).toBe("https://covers.tryliner.fun/c/token?size=384");
    expect(
      sizedCoverUrl("https://covers.tryliner.fun/c/token?size=1024", 2000, 2),
    ).toBe("https://covers.tryliner.fun/c/token?size=1024");
  });

  it("leaves unknown and non-http URLs untouched", () => {
    expect(sizedCoverUrl("https://example.com/cover.jpg", 38, 1)).toBe(
      "https://example.com/cover.jpg",
    );
    expect(sizedCoverUrl("blob:https://example.com/abc", 38, 1)).toBe(
      "blob:https://example.com/abc",
    );
  });
});
