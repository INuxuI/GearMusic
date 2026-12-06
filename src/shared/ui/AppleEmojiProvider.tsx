import { EmojiProvider } from "react-apple-emojis";
import { emojiData } from "./emojiData";

export function AppleEmojiProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  return <EmojiProvider data={emojiData}>{children}</EmojiProvider>;
}

export default AppleEmojiProvider;
