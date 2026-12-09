import { expect, test } from "@playwright/test";

const projectName = "会跳的方块";
const projectDescription = "做一个会跳的方块游戏";

test("建项目 → iframe 显示项目名与描述 → undo → redo，并加载模组 bundle", async ({ page }) => {
  const moduleRequests: { url: string; status: number }[] = [];
  page.on("response", (response) => {
    const url = response.url();
    if (url.includes("/mods/") && url.endsWith("/main.js")) {
      moduleRequests.push({ url, status: response.status() });
    }
  });

  await page.goto("/");
  await expect(page.getByTestId("app-shell")).toBeVisible({ timeout: 60000 });

  await page.waitForFunction(() => Boolean((window as any).__GM_MOD_HOST__), undefined, {
    timeout: 60000
  });
  const loaded = await page.evaluate(() => (window as any).__GM_MOD_HOST__.loaded as string[]);
  expect(loaded).toContain("flow-new-game");
  expect(loaded).toContain("flow-run-game");

  await page.getByPlaceholder("项目名").fill(projectName);
  await page.getByPlaceholder("项目描述").fill(projectDescription);
  await page.getByRole("button", { name: "提交" }).click();
  await expect(page.getByText(/已创建项目/)).toBeVisible({ timeout: 60000 });

  const projectCard = page.locator(".project").first();
  await expect(projectCard).toBeVisible();
  await projectCard.getByRole("button", { name: "运行" }).click();

  const iframe = page.locator('iframe[title="运行预览"]');
  await expect(iframe).toBeVisible({ timeout: 60000 });
  const frame = page.frameLocator('iframe[title="运行预览"]');
  await expect(frame.locator(".gm-desc-src")).toContainText(projectDescription, { timeout: 60000 });
  await expect(frame.locator(".gm-title")).toContainText(projectName, { timeout: 60000 });

  await page.getByRole("button", { name: "撤销" }).click();
  await expect(page.getByRole("button", { name: "重做" })).toBeEnabled({ timeout: 30000 });
  await page.getByRole("button", { name: "重做" }).click();

  await page.locator(".project").first().getByRole("button", { name: "运行" }).click();
  const frameAfter = page.frameLocator('iframe[title="运行预览"]');
  await expect(frameAfter.locator(".gm-desc-src")).toContainText(projectDescription, {
    timeout: 60000
  });

  const bundle = moduleRequests.find((item) =>
    item.url.includes("/mods/flow-new-game/dist/static/js/main.js")
  );
  expect(bundle?.status).toBe(200);
});
