import { extractHtml, needsRender } from "./extract";

type BrowserPage = {
  route(pattern: string, handler: (route: { request(): { url(): string; resourceType(): string }; abort(): Promise<void>; continue(): Promise<void> }) => Promise<void>): Promise<void>;
  goto(url: string, options: { waitUntil: "domcontentloaded"; timeout: number }): Promise<unknown>;
  content(): Promise<string>;
  close(): Promise<void>;
};

type PlaywrightModule = {
  chromium: {
    launch(options: { headless: boolean; args: string[] }): Promise<{
      newContext(options: { acceptDownloads: boolean; serviceWorkers: "block" }): Promise<{
        newPage(): Promise<BrowserPage>;
        close(): Promise<void>;
      }>;
      close(): Promise<void>;
    }>;
  };
};

export async function loadRenderer(): Promise<((url: string, html: string) => Promise<string | null>) | undefined> {
  try {
    const load = new Function("return import('playwright')") as () => Promise<PlaywrightModule>;
    const playwright = await load();
    return async (url, html) => {
      if (!needsRender(html, extractHtml(html, url))) {
        return null;
      }
      const browser = await playwright.chromium.launch({
        headless: true,
        args: ["--disable-sync", "--no-first-run", "--no-default-browser-check"],
      });
      try {
        const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block" });
        const page = await context.newPage();
        const origin = new URL(url).origin;
        await page.route("**/*", async (route) => {
          const request = route.request();
          const target = request.url();
          const type = request.resourceType();
          if (type === "image" || type === "font" || type === "media" || !target.startsWith(origin)) {
            await route.abort();
            return;
          }
          await route.continue();
        });
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15_000 });
        const content = await page.content();
        await page.close();
        await context.close();
        return content.slice(0, 1_000_000);
      } finally {
        await browser.close();
      }
    };
  } catch {
    return undefined;
  }
}
