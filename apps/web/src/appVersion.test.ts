import { describe, it, expect } from "vitest";
import { versionLabel } from "./appVersion";

describe("versionLabel", () => {
  it("shows the version and commit, naming the environment everywhere but the live site", () => {
    expect(versionLabel("0.1.0", "a4bac82", "production")).toBe("v0.1.0 (a4bac82)");
    expect(versionLabel("0.1.0", "a4bac82", "dev")).toBe("v0.1.0 (a4bac82) · dev");
    expect(versionLabel("0.1.0", "a4bac82", "local")).toBe("v0.1.0 (a4bac82) · local");
  });
});
