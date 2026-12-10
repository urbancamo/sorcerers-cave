import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const change = vi.fn();
vi.mock("convex/react", () => ({ useAction: () => change }));
vi.mock("../../convex/_generated/api", () => ({ api: { invites: { changePassword: "changePassword" } } }));

import { ChangePassword } from "./ChangePassword";

beforeEach(() => { change.mockReset(); }); // not `() => change.mockReset()`: a returned function is run as cleanup
const open = () => fireEvent.click(screen.getByRole("button", { name: "Change password" }));
const fill = (current: string, next: string, confirm = next) => {
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: current } });
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: next } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: confirm } });
};
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Change password" }));

describe("ChangePassword", () => {
  it("starts closed, with just a button", () => {
    render(<ChangePassword />);
    expect(screen.queryByLabelText("Current password")).toBeNull();
    open();
    expect(screen.getByLabelText("Current password")).toBeInTheDocument();
  });

  it("keeps the button off until there is a current password and a long, confirmed new one", () => {
    render(<ChangePassword />);
    open();
    const go = screen.getByRole("button", { name: "Change password" });
    fill("", "a-long-password");
    expect(go).toBeDisabled();
    fill("old-password", "short");
    expect(go).toBeDisabled();
    fill("old-password", "a-long-password", "");
    expect(go).toBeDisabled();
    fill("old-password", "a-long-password");
    expect(go).toBeEnabled();
  });

  it("will not send two different new passwords", () => {
    render(<ChangePassword />);
    open();
    fill("old-password", "a-long-password", "a-long-passwore");
    submit();
    expect(screen.getByRole("alert")).toHaveTextContent("do not match");
    expect(change).not.toHaveBeenCalled();
  });

  it("sends both passwords, then closes and says it is done", async () => {
    change.mockResolvedValue(null);
    render(<ChangePassword />);
    open();
    fill("old-password", "a-long-password");
    submit();
    await waitFor(() => expect(change).toHaveBeenCalledWith({ currentPassword: "old-password", newPassword: "a-long-password" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Password changed");
    expect(screen.queryByLabelText("Current password")).toBeNull();
  });

  it("shows the server's reason and keeps the form open", async () => {
    change.mockRejectedValue(new Error("Uncaught Error: The current password is not right.\n at x"));
    render(<ChangePassword />);
    open();
    fill("wrong", "a-long-password");
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("current password is not right");
    expect(screen.getByLabelText("Current password")).toBeInTheDocument();
  });
});
