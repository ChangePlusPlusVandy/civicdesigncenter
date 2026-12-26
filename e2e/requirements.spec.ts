// Requirements that need a real browser and the real server
// (docs/agents/REQUIREMENTS.md). Running at all in Chromium with no install is
// REQ-100.

import { gzipSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";

test("REQ-001, REQ-008, REQ-102: the routes open and the first load is small", async ({
  page,
  request,
}) => {
  // REQ-001: the home page.
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Join a game/ })).toBeVisible();

  // REQ-102: initial JavaScript under 250 KB gzipped.
  const html = await (await request.get("/")).text();
  const scripts = [
    ...html.matchAll(/<script[^>]+src="([^"]+)"/g),
    ...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g),
  ].map((m) => m[1]!);
  expect(scripts.length).toBeGreaterThan(0);
  let gzipped = 0;
  for (const src of new Set(scripts)) {
    gzipped += gzipSync(await (await request.get(src)).body()).length;
  }
  expect(gzipped).toBeLessThan(250 * 1024);

  // REQ-008: the idle sandbox lives under /sandbox.
  await page.goto("/sandbox");
  await expect(page.getByText("Page not found")).toHaveCount(0);
  await expect(page.locator("body")).not.toBeEmpty();
});

// The teacher's main button. It asks first when a city is not ready.
async function step(teacher: Page, name: string) {
  await teacher.getByRole("button", { name, exact: true }).first().click();
  await teacher
    .getByRole("dialog")
    .getByRole("button", { name, exact: true })
    .click({ timeout: 2000 })
    .catch(() => {});
}

test("a teacher runs a game from start to end (REQ-040 – REQ-061, REQ-109)", async ({
  browser,
}) => {
  const teacher = await (await browser.newContext()).newPage();
  await teacher.goto("/teach");
  await teacher.getByRole("button", { name: /create an account/i }).click();
  await teacher.getByLabel("Name", { exact: true }).fill("Test Teacher");
  await teacher.getByLabel("Email").fill(`r${Date.now()}@example.com`);
  await teacher.getByLabel("Password").fill("correct horse battery");
  await teacher.getByLabel("Invite code").fill("e2e-invite");
  await teacher.getByRole("button", { name: "Create account" }).click();

  // REQ-040, REQ-006: a game from a scenario, with a room code, at /teach/:id.
  await teacher.getByRole("button", { name: "New game" }).first().click();
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/teach\/\d+$/);
  const projectorUrl = (await teacher
    .getByRole("link", { name: "Open projector" })
    .getAttribute("href"))!;
  const code = /projector\/([A-Z0-9]+)/.exec(projectorUrl)![1]!;
  expect(code).toMatch(/^[A-Z0-9]{4,8}$/);

  // REQ-109: a name that fails the profanity filter is refused.
  const student = await (await browser.newContext()).newPage();
  await student.goto(`/join?code=${code}`);
  await student.getByLabel("Your name").fill("Shithead");
  await student.getByRole("button", { name: "Join", exact: true }).click();
  await expect(student.getByRole("alert")).toBeVisible();
  await expect(student.getByTestId("pin")).toHaveCount(0);

  // REQ-002: joining with a clean name.
  await student.getByLabel("Your name").fill("Cassidy");
  await student.getByRole("button", { name: "Join", exact: true }).click();
  await expect(student.getByTestId("pin")).toHaveText(/^\d{4}$/);
  // REQ-012: the PIN first, then the city view, still open after a reload.
  await student.getByRole("link", { name: "Go to my city" }).click();
  await expect(student).toHaveURL(new RegExp(`/city/${code}$`));
  await student.reload();
  await expect(student.locator("header h1")).not.toHaveText("");

  // REQ-005: the projector view.
  const projector = await (await browser.newContext()).newPage();
  await projector.goto(projectorUrl);
  await expect(projector.getByText(code).first()).toBeVisible();

  // REQ-042: start, pause, resume, advance.
  await step(teacher, "Start the game");
  await expect(teacher.getByText(/Round 1/).first()).toBeVisible();
  // REQ-046: bids are hidden by default.
  await teacher.getByRole("tab", { name: "Auction" }).click();
  await expect(
    teacher.getByRole("button", { name: "Show bids" }),
  ).toHaveAttribute("aria-pressed", "true");
  await teacher.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(projector.getByText("Paused").first()).toBeVisible();
  await teacher.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(projector.getByText("Paused")).toHaveCount(0);
  await step(teacher, "Close bids");
  await expect(projector.getByText("Build").first()).toBeVisible();

  // REQ-029: the trade view switches back to the city view.
  await student.goto(`/play/${code}`);
  await student.getByRole("button", { name: /my PIN and team/ }).click();
  await student.getByRole("link", { name: "Show the whole city" }).click();
  await expect(student).toHaveURL(new RegExp(`/city/${code}$`));
  await expect(student.getByRole("group", { name: "Map" })).toBeVisible();

  // REQ-042: end the game.
  await step(teacher, "End game");
  await expect(teacher.getByText(/Game over/).first()).toBeVisible();

  // REQ-060, REQ-061, REQ-107: both CSVs, players only by participant_id.
  const gameId = teacher.url().split("/").pop();
  for (const file of ["events.csv", "snapshots.csv"]) {
    const res = await teacher.request.get(
      `/api/games/${gameId}/export/${file}`,
    );
    expect(res.status(), file).toBe(200);
    const csv = await res.text();
    expect(csv, file).not.toMatch(/Cassidy|Test Teacher|example\.com/i);
    if (file === "events.csv") {
      expect(csv.split("\r\n")[0]).toContain("participant_id");
    }
  }
});
