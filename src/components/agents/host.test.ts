import { describe, expect, it } from "vitest";
import { browserAgentsHost } from "./host";

describe("browserAgentsHost", () => {
  it("hides desktop-only speech to text in the remote UI", () => {
    expect(browserAgentsHost.speechToText).toBeUndefined();
  });
});
