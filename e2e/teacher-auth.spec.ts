// Teacher accounts from the web client (ARCH-040). The server takes only
// JSON on /api/auth/* (ARCH-044), so this checks every call the client makes
// there still gets through: sign-up, sign-out and sign-in.

import { expect, test } from "@playwright/test";

test("ARCH-040, ARCH-044: a teacher signs up, signs out and signs back in", async ({
  page,
}) => {
  const email = `auth${Date.now()}@example.com`;
  const password = "correct horse battery";
  const newGame = page.getByRole("button", { name: "New game" }).first();

  await page.goto("/teach");
  await page.getByRole("button", { name: /create an account/i }).click();
  await page.getByLabel("Name", { exact: true }).fill("Test Teacher");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Invite code").fill("e2e-invite");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(newGame).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email")).toBeVisible();
  // The session is gone on the server, not only in the page.
  await page.reload();
  await expect(page.getByLabel("Email")).toBeVisible();

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(newGame).toBeVisible();
  await page.reload();
  await expect(newGame).toBeVisible();
});
