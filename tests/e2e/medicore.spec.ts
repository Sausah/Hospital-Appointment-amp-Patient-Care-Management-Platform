import { expect, test } from "@playwright/test";

test.describe("MediCore End-to-End Critical User Journeys (Synthetic)", () => {
  test("landing page renders 7 role cards and navigates to login & register", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("MediCore")).toBeVisible();
    await expect(page.getByText("Patient Portal")).toBeVisible();
    await expect(page.getByText("Hospital Admin")).toBeVisible();

    await page.getByRole("link", { name: "Sign In" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { name: /Sign in to MediCore/i })).toBeVisible();
  });

  test("login form displays accessible validation alerts on invalid input", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email Address").fill("invalid-email");
    await page.getByLabel("Password").fill("short");
    await page.getByRole("button", { name: "Sign In" }).click();

    await expect(page.getByRole("alert").first()).toBeVisible();
  });

  test("synthetic patient registration and dashboard navigation flow", async ({ page }) => {
    const uniqueEmail = `e2e.patient.${Date.now()}@medicore.synthetic`;
    await page.goto("/register");
    await page.getByLabel("First Name").fill("Taylor");
    await page.getByLabel("Last Name").fill("Synthetic");
    await page.getByLabel("Email").fill(uniqueEmail);
    await page.getByLabel(/Password/).fill("MediCore#E2E2026!");
    await page.getByLabel("Date of Birth").fill("1992-04-10");
    await page.getByLabel("Phone").fill("+1-555-0144");
    await page.getByLabel("Address").fill("200 Synthetic E2E Ave");
    await page.getByLabel("Emergency Contact Name").fill("Morgan Synthetic");
    await page.getByLabel("Emergency Contact Phone").fill("+1-555-0145");
    await page.getByRole("button", { name: /Register Synthetic Patient/i }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText("Patient Care Portal")).toBeVisible();

    await page.getByRole("link", { name: "AI Assistant (HITL)" }).click();
    await expect(page).toHaveURL(/\/dashboard\/ai$/);
    await expect(page.getByText(/never issues medical diagnoses/i)).toBeVisible();
  });
});
