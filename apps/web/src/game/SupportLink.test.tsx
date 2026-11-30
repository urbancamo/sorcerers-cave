import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KOFI_URL, SupportLink } from "./SupportLink";

describe("SupportLink", () => {
  it("opens the Ko-fi page in a new tab without giving it access to the game's window", () => {
    render(<SupportLink />);
    const a = screen.getByRole("link", { name: "Support the game on Ko-fi" });
    expect(a).toHaveAttribute("href", KOFI_URL);
    expect(a).toHaveAttribute("target", "_blank");
    expect(a.getAttribute("rel")).toContain("noopener");
  });
});
