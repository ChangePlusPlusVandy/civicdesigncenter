// Signing a teacher in (REQ-006, ARCH-041). The server can accept the email
// and password while the browser drops the session cookie, for example on a
// preview whose API is on another site. The next check then still finds
// nobody signed in, so that is reported instead of waiting forever.

export const COOKIE_NOT_KEPT =
  "Your browser didn't keep you signed in. Allow cookies for this site, then sign in again.";

// The problem to show, or "" once the teacher is signed in. `check` resolves
// to null when the server still sees nobody signed in.
export async function signInProblem(
  send: () => Promise<unknown>,
  check: () => Promise<unknown>,
): Promise<string> {
  try {
    await send();
    return (await check()) === null ? COOKIE_NOT_KEPT : "";
  } catch (e) {
    return e instanceof Error ? e.message : "That didn't work. Try again.";
  }
}
