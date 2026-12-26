import { expect, test, type Page } from "@playwright/test";

// Types the student's name on /sandbox/join, presses Join game and waits
// until the student is in the game.
//
// The server answers a join in a few milliseconds, but the page has to run
// JavaScript to take the typing and the click and to read the answer.
// Headless Chromium draws WebGL on the CPU, so the join page's 3D backdrop,
// and any other game page drawing its map in the same browser, can hold the
// page's main thread for many seconds on a busy machine. The button then
// still says "Joining…" long after the server replied. So each wait here is
// a third of the test's own time (30 s, or 90 s in a test.slow() test), not
// expect's 5 s. A refused join still fails at once, with its message.
export async function joinAndWait(
  page: Page,
  code: string,
  name: string,
): Promise<void> {
  const timeout = test.info().timeout / 3;
  const refused = page
    .getByRole("region", { name: "Join a game" })
    .getByRole("alert");
  const joined = page.getByText(/You're on/);
  await page.getByLabel("Your name").fill(name, { timeout });
  await page.getByRole("button", { name: "Join game" }).click({ timeout });
  await expect(joined.or(refused)).toBeVisible({ timeout });
  if (await refused.isVisible()) {
    throw new Error(`The join was refused: ${await refused.innerText()}`);
  }
  await expect(page).toHaveURL(new RegExp(`/sandbox/play/${code}$`));
}
