import { normalizeUsername } from "./auth";

export const MIN_PASSWORD = 10;
const MAX_PASSWORD = 128;

/** Throws an Error whose message can be shown to the person setting the password. */
export function validatePassword(password: string): void {
  if (password.length < MIN_PASSWORD) throw new Error(`The password must be at least ${MIN_PASSWORD} characters.`);
  if (password.length > MAX_PASSWORD) throw new Error(`The password must be at most ${MAX_PASSWORD} characters.`);
}

/** The login name, lower-cased and checked: 3 to 40 characters of letters, digits, dot, dash and underscore, starting with a letter or digit. */
/** An admin's username is their email address (lower-cased). Accounts made before 2026-11-30 may still have a short name; they sign
 *  in as before until renamed (admin:renameUser), but every new or renamed account needs an address. Nothing is ever emailed. */
export function validateUsername(raw: string): string {
  const name = normalizeUsername(raw);
  if (name.length > 254 || !/^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(name)) {
    throw new Error("The username must be an email address, such as name@example.com.");
  }
  return name;
}
