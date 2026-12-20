import { describe, expect, it } from "vitest";
import { parseMarketplaceInstallLink } from "./marketplace";

describe("parseMarketplaceInstallLink", () => {
  it("parses plugin and theme IDs", () => {
    expect(parseMarketplaceInstallLink("arc://install/arc-nife")).toEqual({
      id: "arc-nife",
    });
    expect(
      parseMarketplaceInstallLink("arc://install/theme.midnight_1"),
    ).toEqual({ id: "theme.midnight_1" });
  });

  it("rejects malformed hosts, paths, and extra segments", () => {
    expect(parseMarketplaceInstallLink("arc://install")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/arc-nife/")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/arc-nife/extra")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://other/arc-nife")).toBeNull();
    expect(parseMarketplaceInstallLink("arc:///arc-nife")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/a")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/UPPER")).toBeNull();
    expect(parseMarketplaceInstallLink("not a url")).toBeNull();
  });

  it("rejects queries, hashes, and wrong schemes", () => {
    expect(parseMarketplaceInstallLink("arc://install/arc-nife?x=1")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/arc-nife?")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/arc-nife#top")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/arc-nife#")).toBeNull();
    expect(parseMarketplaceInstallLink("https://install/arc-nife")).toBeNull();
  });

  it("ignores unrelated arc links", () => {
    expect(parseMarketplaceInstallLink("arc://plugin/callback")).toBeNull();
  });
});
