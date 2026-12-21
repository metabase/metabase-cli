import { expect, test } from "@playwright/test";

test("first page renders", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.goto("");
  // A first render that throws leaves no heading: its error, not the missing heading, is the failure.
  try {
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  } finally {
    expect(errors).toEqual([]);
  }
});
