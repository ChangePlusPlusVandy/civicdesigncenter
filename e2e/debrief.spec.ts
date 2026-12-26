// The class debrief after the game ends (REQ-070 – REQ-073), with real
// browsers and the real server: a teacher plays two rounds with a student,
// ends the game and shows the debrief on the projector.

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function step(teacher: Page, name: string) {
  await teacher.getByRole("button", { name, exact: true }).first().click();
  await teacher
    .getByRole("dialog")
    .getByRole("button", { name, exact: true })
    .click({ timeout: 2000 })
    .catch(() => {});
}

// REQ-106: no WCAG 2.2 AA problem that axe can find.
async function expectAccessible(...pages: Page[]) {
  for (const page of pages) {
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`),
      page.url(),
    ).toEqual([]);
  }
}

test("the teacher shows the class how nature changed (REQ-070 – REQ-073)", async ({
  browser,
}) => {
  const teacher = await (await browser.newContext()).newPage();
  await teacher.goto("/teach");
  await teacher.getByRole("button", { name: /create an account/i }).click();
  await teacher.getByLabel("Name", { exact: true }).fill("Test Teacher");
  await teacher.getByLabel("Email").fill(`d${Date.now()}@example.com`);
  await teacher.getByLabel("Password").fill("correct horse battery");
  await teacher.getByLabel("Invite code").fill("e2e-invite");
  await teacher.getByRole("button", { name: "Create account" }).click();
  await teacher.getByRole("button", { name: "New game" }).first().click();
  await teacher.getByRole("button", { name: "Create game" }).click();
  await expect(teacher).toHaveURL(/\/teach\/\d+$/);
  const projectorUrl = (await teacher
    .getByRole("link", { name: "Open projector" })
    .getAttribute("href"))!;
  const code = /projector\/([A-Z0-9]+)/.exec(projectorUrl)![1]!;

  const student = await (
    await browser.newContext({ viewport: { width: 360, height: 740 } })
  ).newPage();
  await student.goto(`/join?code=${code}`);
  await student.getByLabel("Your name").fill("Robin");
  await student.getByRole("button", { name: "Join", exact: true }).click();
  await student.getByRole("link", { name: "Go to my city" }).click();
  const projector = await (await browser.newContext()).newPage();
  await projector.goto(projectorUrl);
  await expect(projector.getByText(code).first()).toBeVisible();

  // Two rounds, then the end.
  await step(teacher, "Start the game");
  for (const name of [
    "Close bids",
    "Run the round",
    "Start next round",
    "Close bids",
    "Run the round",
  ]) {
    await step(teacher, name);
    await expect(
      teacher.getByRole("button", { name, exact: true }),
    ).toHaveCount(0);
  }
  await step(teacher, "End game");

  // REQ-072: the console opens on its debrief; the projector keeps the
  // closing card until the teacher shows it.
  await expect(teacher.getByRole("tab", { name: "Debrief" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    teacher.getByRole("heading", { name: "How nature changed" }),
  ).toBeVisible();
  await expect(
    projector.getByRole("heading", { name: /rounds? together/ }),
  ).toBeVisible();
  await expect(
    projector.getByRole("heading", { name: "How nature changed" }),
  ).toHaveCount(0);

  // REQ-071: shown on the projector, with the chart's numbers and questions.
  await teacher.getByRole("button", { name: "Show on projector" }).click();
  await expect(
    teacher.getByText("The projector shows this debrief."),
  ).toBeVisible();
  const debrief = projector.getByRole("region", { name: "How nature changed" });
  await expect(debrief).toBeVisible();
  await expect(debrief.getByRole("table")).toContainText("Round 2");
  await expect(debrief.getByRole("listitem").first()).toContainText("?");
  await expect(projector.getByRole("region", { name: "Cities" })).toBeVisible();
  await expect(
    projector.getByRole("heading", { name: /rounds? together/ }),
  ).toHaveCount(0);

  // REQ-073: the student's own rounds.
  await expect(
    student.getByRole("region", { name: "Your city, round by round" }),
  ).toContainText("Round 2");
  await expectAccessible(teacher, projector, student);

  // And back to the closing card.
  await teacher.getByRole("button", { name: "Show the closing card" }).click();
  await expect(
    projector.getByRole("heading", { name: /rounds? together/ }),
  ).toBeVisible();
});
