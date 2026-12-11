import { expect, test } from "@playwright/test";

test("app renders", async ({ page }) => {
  await page.goto("");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Pages" })).toBeVisible();
});
