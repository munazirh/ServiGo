import { expect, test } from "@playwright/test";

test("@smoke customer home loads", async ({ page }) => {
  await page.route(/cloudinary\.com/i, (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("button", { name: /sign in/i }).first()).toBeVisible();
});
