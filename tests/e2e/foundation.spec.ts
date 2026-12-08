import { expect, test } from "@playwright/test";

test("foundation page communicates the system scope without fabricated records", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "One reliable place to run your business." })).toBeVisible();
  await expect(page.getByText("No sample business data is shown.")).toBeVisible();
});
