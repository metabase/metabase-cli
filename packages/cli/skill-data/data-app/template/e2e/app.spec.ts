import { expect, test } from "@playwright/test";

// Checks what every app keeps, not the starter's text, so it holds once the pages are the app's.
test("first page renders", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.goto("");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
