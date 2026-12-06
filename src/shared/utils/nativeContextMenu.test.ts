// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { suppressNativeContextMenu } from "./nativeContextMenu";

function rightClick(): MouseEvent {
  return new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
}

describe("suppressNativeContextMenu", () => {
  let disposers: Array<() => void> = [];

  afterEach(() => {
    for (const dispose of disposers) dispose();
    disposers = [];
  });

  it("cancels the native menu without swallowing custom menu handlers", () => {
    const customHandler = vi.fn();
    document.addEventListener("contextmenu", customHandler);
    disposers.push(() =>
      document.removeEventListener("contextmenu", customHandler),
    );
    disposers.push(suppressNativeContextMenu(document));

    const event = rightClick();
    document.body.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(customHandler).toHaveBeenCalledTimes(1);
  });

  it("leaves the page untouched once disposed", () => {
    suppressNativeContextMenu(document)();

    const event = rightClick();
    document.body.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });
});
