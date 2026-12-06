import type { EmojiData } from "react-apple-emojis";

// The app only renders the language flags, so importing the whole Apple emoji
// catalogue (~400 KB) at startup would be wasted work. This is the subset used
// by `LOCALE_OPTIONS`, served from the same Apple source as before.
export const emojiData: EmojiData = {
  baseUrl: "https://em-content.zobj.net/source/apple/419/",
  emojis: {
    "flag-united-kingdom": "flag-united-kingdom_1f1ec-1f1e7.png",
    "flag-spain": "flag-spain_1f1ea-1f1f8.png",
    "flag-russia": "flag-russia_1f1f7-1f1fa.png",
    "flag-ukraine": "flag-ukraine_1f1fa-1f1e6.png",
    "flag-germany": "flag-germany_1f1e9-1f1ea.png",
    "flag-italy": "flag-italy_1f1ee-1f1f9.png",
    "flag-france": "flag-france_1f1eb-1f1f7.png",
    "flag-poland": "flag-poland_1f1f5-1f1f1.png",
    "flag-turkey": "flag-turkey_1f1f9-1f1f7.png",
    "flag-brazil": "flag-brazil_1f1e7-1f1f7.png",
    "flag-indonesia": "flag-indonesia_1f1ee-1f1e9.png",
  },
};
