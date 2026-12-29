import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { io } from "socket.io-client";
import { CHUNK_SIZE, MAX_FILE_SIZE, type Welcome } from "../lib/protocol";
import { unzipSync } from "fflate";

async function rename(page: Page, name: string) {
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByLabel("Device name", { exact: true }).fill(name);
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await page.getByRole("link", { name: "Overview", exact: true }).click();
}

async function expectTimeFormat(page: Page, hour12: boolean) {
  const time = page.locator("tbody tr:visible time").first();
  const expected = await time.evaluate(
    (element, use12Hour) =>
      new Date(element.getAttribute("datetime")!).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        hour12: use12Hour,
      }),
    hour12,
  );
  await expect(time).toHaveText(expected);
}

test("pairing opens from the sidebar or mobile header on every page", async ({
  page,
}, testInfo) => {
  for (const route of ["/", "/history", "/settings"]) {
    await page.goto(route);
    await expect(page.locator(".network-pill")).toHaveText("Local session");
    const placement =
      testInfo.project.name === "mobile"
        ? page.locator("header")
        : page.locator("aside");
    const connect = placement.getByRole("button", {
      name: "Connect a device",
      exact: true,
    });
    await expect(connect).toBeVisible();
    await expect(
      page
        .locator(".page-heading")
        .getByRole("button", { name: "Connect a device" }),
    ).toHaveCount(0);
    await connect.click();
    const dialog = page.getByRole("dialog", {
      name: "Bring another device closer",
    });
    await expect(dialog).toHaveCount(1);
    await expect(dialog.locator(".qr-frame svg")).toBeVisible();
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("search engines can find and describe the home page", async ({
  page,
  request,
}) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("/sitemap.xml");
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("<loc>https://setu.neerajdhurandher.me/</loc>");
  await page.goto("/");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /^https:\/\/setu\.neerajdhurandher\.me\/?$/,
  );
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  const image = await page
    .locator('meta[property="og:image"]')
    .getAttribute("content");
  const { pathname, search } = new URL(image!);
  const preview = await request.get(pathname + search);
  expect(preview.headers()["content-type"]).toBe("image/png");
  await page.goto("/send");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex",
  );
});

test("copy button shows a tick for two seconds", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  const copy = page
    .locator(".overview-pairing")
    .getByRole("button", { name: "Copy Wi-Fi address" });
  await copy.click();
  await expect(copy.locator(".lucide-check")).toBeVisible();
  await expect(copy.locator(".lucide-copy")).toBeVisible({ timeout: 4_000 });
});

test("Settings automatically saves edits and persists the system theme", async ({
  page,
}) => {
  await page.goto("/settings");
  await expect(page.locator(".network-pill")).toHaveText("Local session");
  await expect(
    page.getByRole("button", { name: "Save preferences" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Reset", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Reset", exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await page.getByLabel("Device name", { exact: true }).fill("");
  await expect(page.locator(".settings-save")).toContainText(
    "Device names must",
  );
  await page
    .getByLabel("Device name", { exact: true })
    .fill("Auto-saved device");
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await page
    .getByRole("switch", { name: "Received share notifications" })
    .uncheck();
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await page.getByLabel("Room PIN", { exact: true }).fill("12");
  await expect(page.locator(".settings-save")).toContainText("Room PINs must");
  await page.getByLabel("Room PIN", { exact: true }).fill("1234");
  await page.getByLabel("Room PIN", { exact: true }).blur();
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem("setu.preferences")!).pin,
      ),
    )
    .toBe("1234");
  await page.getByLabel("Room PIN", { exact: true }).fill("");
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByRole("button", { name: "System", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await page.reload();
  await expect(
    page.getByRole("button", { name: "System", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.getByLabel("Device name", { exact: true })).toHaveValue(
    "Auto-saved device",
  );
  await expect(
    page.getByRole("switch", { name: "Received share notifications" }),
  ).not.toBeChecked();
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "System", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your sharing space." }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("Settings loads saved preferences without a socket and preserves edits when it reconnects", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("setu.preferences"))
      localStorage.setItem(
        "setu.preferences",
        JSON.stringify({
          name: "Original device",
          theme: "light",
          timeFormat: "24h",
          pin: "",
          notifications: true,
        }),
      );
  });
  await page.route("**/socket.io/**", (route) => route.abort());
  await page.goto("/settings");
  await expect(page.locator(".network-pill")).toHaveText("Offline");
  await expect(page.getByLabel("Device name", { exact: true })).toHaveValue(
    "Original device",
  );
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.getByLabel("Room PIN", { exact: true })).toBeEnabled();
  await page.getByLabel("Device name", { exact: true }).fill("Offline device");
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await page.unroute("**/socket.io/**");
  await expect(page.locator(".network-pill")).toHaveText("Local session", {
    timeout: 15_000,
  });
  await expect(page.getByLabel("Device name", { exact: true })).toHaveValue(
    "Offline device",
  );
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await expect(page.getByLabel("Device name", { exact: true })).toHaveValue(
    "Original device",
  );
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page.locator(".self-device")).toContainText("Original device");
});

test("Settings saves locally when configuration fails and applies edits after recovery", async ({
  page,
}) => {
  await page.route("**/api/config", (route) => route.abort());
  await page.goto("/settings");
  await expect(page.locator(".network-pill")).toHaveText("Offline");
  await expect(page.getByLabel("Device name", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Room PIN", { exact: true })).toBeDisabled();
  await expect(page.locator(".settings-form")).toContainText(
    "Room settings are unavailable until the server configuration loads.",
  );
  await page
    .getByLabel("Device name", { exact: true })
    .fill("Recovered device");
  await expect(page.locator(".settings-save")).toContainText(
    "All changes saved",
  );
  await page.unroute("**/api/config");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".network-pill")).toHaveText("Local session");
  await expect(page.getByLabel("Room PIN", { exact: true })).toBeEnabled();
  await expect(page.getByLabel("Device name", { exact: true })).toHaveValue(
    "Recovered device",
  );
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page.locator(".self-device")).toContainText("Recovered device");
});

test("transfer feedback shows real progress, speed, pause, and interruption", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await expect(page.locator(".network-pill")).toHaveText("Local session");
  await rename(page, "Feedback Receiver");
  const sender = io(new URL("/", page.url()).origin, {
    transports: ["websocket"],
    reconnection: false,
    auth: {
      sessionId: randomUUID(),
      name: "Feedback Sender",
      platform: "desktop",
      os: "Test",
      pin: "",
    },
  });
  try {
    const welcome = await new Promise<Welcome>((resolve, reject) => {
      sender.once("welcome", resolve);
      sender.once("connect_error", reject);
    });
    const recipient = welcome.devices.find(
      (device) => device.name === "Feedback Receiver",
    )!;
    const offered = await sender.timeout(5000).emitWithAck("offer", {
      kind: "file",
      recipientId: recipient.id,
      name: "measured.bin",
      size: CHUNK_SIZE * 4,
      mime: "application/octet-stream",
    });
    expect(offered.ok).toBe(true);
    const queued = await sender.timeout(5000).emitWithAck("offer", {
      kind: "file",
      recipientId: recipient.id,
      name: "queued.bin",
      size: CHUNK_SIZE * 4,
      mime: "application/octet-stream",
    });
    expect(queued.ok).toBe(true);
    const dialog = page.getByRole("dialog");
    const transfer = dialog
      .locator(".transfer-item")
      .filter({ hasText: "measured.bin" });
    await transfer.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(transfer.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "0",
    );
    const chunk = await sender.timeout(5000).emitWithAck("chunk", {
      id: offered.transfer.id,
      offset: 0,
      data: Buffer.alloc(CHUNK_SIZE, 1),
    });
    expect(chunk.ok).toBe(true);
    await expect(transfer.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "25",
    );
    await expect(transfer.locator(".transfer-telemetry")).toContainText("25%");
    await expect(transfer.locator(".transfer-telemetry")).toContainText("/s");
    await expect(transfer.locator(".transfer-telemetry")).toContainText(
      "remaining",
    );
    await expect(
      page.locator(
        '.transfer-section [aria-label="Overall transfer progress"]:visible',
      ),
    ).toHaveAttribute("aria-valuenow", "13");
    await page.screenshot({
      path: testInfo.outputPath("transfer-feedback.png"),
      animations: "disabled",
    });
    await transfer
      .getByRole("button", { name: "Pause measured.bin", exact: true })
      .click();
    await expect(transfer.getByRole("status")).toHaveText("Paused");
    await transfer
      .getByRole("button", { name: "Resume measured.bin", exact: true })
      .click();
    await expect(transfer.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "25",
    );
    sender.disconnect();
    await expect(transfer.getByRole("status")).toHaveText("Failed");
    await expect(transfer).toContainText("Reconnect both devices");
  } finally {
    sender.disconnect();
  }
});

test("bulk incoming approvals, rejections, and ZIP downloads keep individual controls", async ({
  page,
}) => {
  await page.goto("/receive");
  await expect(page.locator(".network-pill")).toHaveText("Local session");
  await rename(page, "Bulk Receiver");
  const sender = io(new URL("/", page.url()).origin, {
    transports: ["websocket"],
    reconnection: false,
    auth: {
      sessionId: randomUUID(),
      name: "Bulk Sender",
      platform: "desktop",
      os: "Test",
      pin: "",
    },
  });
  try {
    const welcome = await new Promise<Welcome>((resolve, reject) => {
      sender.once("welcome", resolve);
      sender.once("connect_error", reject);
    });
    const recipient = welcome.devices.find(
      (device) => device.name === "Bulk Receiver",
    )!;
    async function offer(name: string, size: number) {
      const reply = await sender.timeout(5000).emitWithAck("offer", {
        kind: "file",
        recipientId: recipient.id,
        name,
        size,
        mime: "application/octet-stream",
      });
      expect(reply.ok).toBe(true);
      return reply.transfer.id as string;
    }
    const bytes = [Buffer.from([0, 1, 255]), Buffer.from("second file")];
    const first = await offer("first.bin", bytes[0].length);
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("button", { name: "Accept all", exact: true }),
    ).toHaveCount(0);
    const second = await offer("second.bin", bytes[1].length);
    await expect(
      dialog.getByRole("button", { name: "Accept all", exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Reject all", exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Accept", exact: true }),
    ).toHaveCount(2);
    await dialog
      .getByRole("button", { name: "Accept all", exact: true })
      .click();
    await expect(dialog.locator('[data-status="transferring"]')).toHaveCount(2);
    const reply = await sender.timeout(5000).emitWithAck("chunk", {
      id: first,
      offset: 0,
      data: bytes[0],
    });
    expect(reply.ok).toBe(true);
    await expect(
      dialog.getByRole("link", { name: "Download first.bin", exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Download all", exact: true }),
    ).toHaveCount(0);
    const completed = await sender.timeout(5000).emitWithAck("chunk", {
      id: second,
      offset: 0,
      data: bytes[1],
    });
    expect(completed.ok).toBe(true);
    await expect(
      dialog.getByRole("link", { name: /^Download .*\.bin$/ }),
    ).toHaveCount(2);
    const downloading = page.waitForEvent("download");
    await dialog
      .getByRole("button", { name: "Download all", exact: true })
      .click();
    const archive = await downloading;
    expect(archive.suggestedFilename()).toBe("setu-received-files.zip");
    const entries = unzipSync(await readFile((await archive.path())!));
    expect(Object.keys(entries).sort()).toEqual(["first.bin", "second.bin"]);
    expect(Buffer.from(entries["first.bin"])).toEqual(bytes[0]);
    expect(Buffer.from(entries["second.bin"])).toEqual(bytes[1]);

    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await page.getByRole("link", { name: "Receive", exact: true }).click();
    const activity = page.locator(".activity-section");
    await expect(
      activity.getByRole("button", { name: "Download all", exact: true }),
    ).toBeVisible();
    await expect(
      activity.getByRole("link", { name: /^Download .*\.bin$/ }),
    ).toHaveCount(2);
    await offer("decline-one.bin", 10);
    await offer("decline-two.bin", 10);
    await expect(
      dialog.getByRole("button", { name: "Reject all", exact: true }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    const queue = page.locator(".transfer-section");
    await expect(
      queue.getByRole("button", { name: "Accept all", exact: true }),
    ).toBeVisible();
    await queue
      .getByRole("button", { name: "Reject all", exact: true })
      .click();
    await expect(page.locator(".transfer-section")).toHaveCount(0);
    await expect(
      activity
        .locator('[class*="status-label"]')
        .filter({ hasText: "rejected", visible: true }),
    ).toHaveCount(2);
    const secondDownload = page.waitForEvent("download");
    await activity
      .getByRole("button", { name: "Download all", exact: true })
      .click();
    const receivedArchive = await secondDownload;
    expect(
      Object.keys(
        unzipSync(await readFile((await receivedArchive.path())!)),
      ).sort(),
    ).toEqual(["first.bin", "second.bin"]);
    await offer("fits.bin", 20);
    await offer("too-large.bin", MAX_FILE_SIZE);
    await dialog
      .getByRole("button", { name: "Accept all", exact: true })
      .click();
    await expect(page.locator(".toast-error")).toContainText(
      "Could not accept 1 file(s). too-large.bin: Receive buffer is full.",
    );
    await expect(dialog.locator('[data-status="transferring"]')).toHaveCount(1);
    await expect(dialog.locator('[data-status="pending"]')).toHaveCount(1);
    await dialog
      .getByRole("button", { name: "Accept all", exact: true })
      .waitFor({ state: "detached" });
    await dialog
      .getByRole("button", { name: "Cancel fits.bin", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: "Reject too-large.bin", exact: true })
      .click();
  } finally {
    sender.disconnect();
  }
});

test("file selections are limited to 1 GB combined", async ({ page }) => {
  await page.goto("/send");
  await expect(page.locator(".file-limit")).toContainText("UP TO 1 GB");
  const dropZone = page.locator(".drop-zone");
  async function dropFile(name: string, size: number) {
    await dropZone.evaluate((element, file) => {
      const dataTransfer = new DataTransfer();
      const simulatedFile = new File([], file.name);
      Object.defineProperty(simulatedFile, "size", { value: file.size });
      Object.defineProperty(dataTransfer, "files", { value: [simulatedFile] });
      element.dispatchEvent(
        new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }),
      );
    }, { name, size });
  }
  await dropFile("at-limit.bin", 1024 ** 3);
  await expect(page.locator(".queued-files")).toContainText("at-limit.bin");
  await dropFile("extra.bin", 1);
  await expect(page.locator(".toast-error")).toContainText(
    "combined size of 1 GB or less",
  );
  await expect(page.locator(".queued-files")).not.toContainText("extra.bin");
});

test("sharing counts, disabled reasons, and tab keyboard navigation are clear", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".network-pill")).toHaveText("Local session");
  const peers = await page.locator(".peer-device").count();
  await expect(page.locator(".devices-section .count-label")).toHaveText(
    String(peers),
  );
  await expect(page.locator(".stats-strip .stat")).toHaveCount(2);
  await expect(page.locator(".stats-strip .stat-label")).toHaveText([
    "Completed shares",
    "Data exchanged",
  ]);
  await expect(
    page.locator(".overview-pairing .pairing-panel.compact"),
  ).toHaveCount(1);
  await expect(page.locator(".overview-summary .pairing-panel")).toHaveCount(0);
  await expect(page.locator(".devices-section .pairing-panel")).toHaveCount(0);
  await expect(page.locator(".self-device")).toContainText("This device");
  await expect(page.locator(".send-status")).toHaveText("Choose a device");
  const files = page.getByRole("tab", { name: "Files", exact: true });
  await files.focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("tab", { name: "Text", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("tab", { name: "Text", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(
    page.getByRole("tab", { name: "Link", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Home");
  await expect(files).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("tab", { name: "Link", exact: true }),
  ).toBeFocused();
});

test("two browsers discover, share, download, and manage history", async ({
  page,
  browser,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const receiverContext = await browser.newContext({
    viewport: testInfo.project.use.viewport,
  });
  const receiver = await receiverContext.newPage();
  receiver.on("pageerror", (error) => errors.push(error.message));
  for (const device of [page, receiver]) {
    await device.addInitScript(() => {
      let requests = 0;
      let releases = 0;
      class Sentinel extends EventTarget {
        released = false;
        async release() {
          this.released = true;
          document.documentElement.dataset.wakeLockReleases = String(
            ++releases,
          );
          this.dispatchEvent(new Event("release"));
        }
      }
      Object.defineProperty(navigator, "wakeLock", {
        configurable: true,
        value: {
          async request() {
            document.documentElement.dataset.wakeLockRequests = String(
              ++requests,
            );
            return new Sentinel();
          },
        },
      });
    });
  }
  try {
    await page.goto("/");
    await expect(page.locator(".network-pill")).toHaveText("Local session");
    await rename(page, "Test Sender");
    await receiver.goto(new URL("/", page.url()).href);
    await expect(receiver.locator(".network-pill")).toHaveText("Local session");
    await rename(receiver, "Test Receiver");
    await expect(
      page.getByRole("button", { name: /Test Receiver/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Test Receiver/ }).click();
    await page.getByRole("tab", { name: "Text", exact: true }).click();
    await page
      .getByLabel("Text or code")
      .fill("const greeting = 'Hello, Setu';");
    await page.getByRole("button", { name: "Send over", exact: true }).click();
    await expect(
      receiver.locator("tbody tr:visible").filter({ hasText: "Hello, Setu" }),
    ).toBeVisible();
    for (const device of [page, receiver])
      expect(
        await device.locator("html").getAttribute("data-wake-lock-requests"),
      ).toBeNull();

    const bytes = Buffer.from("Setu transfer proof.\n".repeat(200_000));
    await page.getByRole("tab", { name: "Files", exact: true }).click();
    await page.getByLabel("Select files", { exact: true }).setInputFiles({
      name: "setu-proof.txt",
      mimeType: "text/plain",
      buffer: bytes,
    });
    await page
      .getByRole("button", { name: "Send 1 file", exact: true })
      .click();
    await expect(
      receiver.getByRole("button", { name: "Accept", exact: true }),
    ).toBeVisible();
    for (const device of [page, receiver])
      await expect(device.locator("html")).toHaveAttribute(
        "data-wake-lock-requests",
        "1",
      );
    await expect(
      receiver.getByRole("link", { name: "Download setu-proof.txt" }),
    ).toHaveCount(0);
    await page.getByRole("link", { name: "Send", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Send something over." }),
    ).toBeVisible();
    const incomingDialog = receiver.getByRole("dialog", {
      name: "Incoming file",
      exact: true,
    });
    await expect(incomingDialog).toContainText("setu-proof.txt");
    await incomingDialog.getByRole("button", { name: "Close dialog" }).click();
    await expect(receiver.getByRole("dialog")).toHaveCount(0);
    await expect(receiver.locator(".transfer-section:visible")).toContainText(
      "setu-proof.txt",
    );
    await receiver.getByRole("link", { name: "Receive", exact: true }).click();
    await expect(
      receiver.getByRole("heading", { name: "Your inbox." }),
    ).toBeVisible();
    await receiver
      .getByRole("button", { name: "Accept", exact: true })
      .filter({ visible: true })
      .click();
    const downloadLink = receiver.getByRole("link", {
      name: "Download setu-proof.txt",
      exact: true,
    });
    await expect(downloadLink).toBeVisible();
    const downloadEvent = receiver.waitForEvent("download");
    await downloadLink.click();
    const download = await downloadEvent;
    expect(await readFile((await download.path())!)).toEqual(bytes);
    await expect(receiver.getByRole("dialog")).toHaveCount(0);
    for (const device of [page, receiver])
      expect(
        await device.locator("html").getAttribute("data-wake-lock-releases"),
      ).toBeNull();

    await page.getByRole("tab", { name: "Link", exact: true }).click();
    await page
      .getByLabel("A link worth sharing")
      .fill("https://example.com/local-sharing");
    await page
      .getByRole("combobox", { name: "SEND TO", exact: true })
      .selectOption({ label: "Test Receiver" });
    await page.getByRole("button", { name: "Send over", exact: true }).click();
    await expect(
      receiver.locator("tbody tr:visible").filter({ hasText: "example.com" }),
    ).toBeVisible();

    await receiver.getByRole("link", { name: "History", exact: true }).click();
    await expect(
      receiver.getByRole("heading", { name: "A little history." }),
    ).toBeVisible();
    const receivedFile = receiver
      .locator("tbody tr:visible")
      .filter({ hasText: "setu-proof.txt" });
    await expect(receivedFile.locator(".download-availability")).toHaveText(
      "Download available",
    );
    await receiver.reload();
    await expect(receivedFile.locator(".download-availability")).toHaveText(
      "Not stored in this tab",
    );
    await expect(
      receivedFile.getByRole("link", { name: "Download setu-proof.txt" }),
    ).toHaveCount(0);
    if (testInfo.project.name === "mobile")
      await expect(receivedFile.locator("time")).toBeVisible();
    await receiver.screenshot({
      path: testInfo.outputPath("received-history.png"),
      fullPage: true,
      animations: "disabled",
    });

    await page.getByRole("link", { name: "History", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "A little history." }),
    ).toBeVisible();
    await expect(page.locator("tbody tr:visible")).toHaveCount(3);
    await expectTimeFormat(page, true);
    await page
      .getByRole("combobox", { name: "Activity type", exact: true })
      .selectOption("file");
    await expect(page.locator("tbody tr:visible")).toHaveCount(1);
    await page
      .getByRole("combobox", { name: "Transfer status", exact: true })
      .selectOption("failed");
    await expect(page.locator("tbody tr:visible")).toHaveCount(0);
    await page
      .getByRole("combobox", { name: "Transfer status", exact: true })
      .selectOption("completed");
    await expect(page.locator("tbody tr:visible")).toHaveCount(1);
    await page
      .getByRole("combobox", { name: "Activity type", exact: true })
      .selectOption("all");
    await page
      .getByRole("combobox", { name: "Transfer status", exact: true })
      .selectOption("all");
    await page
      .getByRole("combobox", { name: "Sort activity", exact: true })
      .selectOption("name-desc");
    await expect(page.locator("tbody tr:visible").first()).toContainText(
      "setu-proof.txt",
    );
    await page
      .getByRole("combobox", { name: "Sort activity", exact: true })
      .selectOption("name-asc");
    await expect(page.locator("tbody tr:visible").first()).toContainText(
      "Hello, Setu",
    );
    await page
      .getByRole("combobox", { name: "Sort activity", exact: true })
      .selectOption("newest");
    await page
      .getByRole("searchbox", { name: "Search activity" })
      .fill("setu-proof");
    await expect(page.locator("tbody tr:visible")).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Search activity" }).fill("");
    await page.getByRole("button", { name: "Received", exact: true }).click();
    await expect(page.locator("tbody tr:visible")).toHaveCount(0);
    await page.getByRole("button", { name: "Sent", exact: true }).click();
    await expect(page.locator("tbody tr:visible")).toHaveCount(3);

    await page.getByRole("link", { name: "Overview", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Your sharing space." }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Connect a device" }).click();
    await expect(
      page.getByRole("dialog").locator(".qr-frame svg"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Close dialog" }).click();
    const formIds = await page
      .locator(".quick-share [id]")
      .evaluateAll((elements) => elements.map((element) => element.id));
    expect(new Set(formIds).size).toBe(formIds.length);
    await page.screenshot({
      path: testInfo.outputPath("overview.png"),
      fullPage: true,
      animations: "disabled",
    });

    for (const route of [
      "Overview",
      "Send",
      "Receive",
      "History",
      "Settings",
    ]) {
      await page.getByRole("link", { name: route, exact: true }).click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }
    await expect(
      page.getByRole("button", { name: "12-hour", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "24-hour", exact: true }).click();
    await page.getByRole("button", { name: "Light", exact: true }).click();
    await expect(page.locator(".settings-save")).toContainText(
      "All changes saved",
    );
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.getByLabel("Device name", { exact: true })).toHaveValue(
      "Test Sender",
    );
    await expect(
      page.getByRole("button", { name: "24-hour", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({
      path: testInfo.outputPath("settings-light.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page.getByRole("link", { name: "History", exact: true }).click();
    await expect(page.locator("tbody tr:visible")).toHaveCount(3);
    await expectTimeFormat(page, false);
    await page
      .getByRole("button", { name: "Clear history", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Clear history", exact: true })
      .click();
    await expect(page.locator("tbody tr:visible")).toHaveCount(0);
    await page.keyboard.press("Alt+1");
    await expect(
      page.getByRole("heading", { name: "Your sharing space." }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
      )
      .toBe(true);
    await page.context().setOffline(true);
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Your sharing space." }),
    ).toBeVisible();
    await expect(page.locator(".network-pill")).toHaveText("Offline");
    await expect(page.locator(".live-indicator")).toHaveText("Offline");
    await page.context().setOffline(false);
    await expect(page.locator(".network-pill")).toHaveText("Local session");
    expect(errors).toEqual([]);
  } finally {
    await receiverContext.close().catch(() => {});
  }
});

test("incoming files open a global popup with approval and download controls", async ({
  page,
  browser,
}, testInfo) => {
  const receiverContext = await browser.newContext({
    viewport: testInfo.project.use.viewport,
  });
  const receiver = await receiverContext.newPage();
  try {
    await page.goto("/");
    await expect(page.locator(".network-pill")).toHaveText("Local session");
    await rename(page, "Popup Sender");
    await receiver.goto(new URL("/", page.url()).href);
    await expect(receiver.locator(".network-pill")).toHaveText("Local session");
    await rename(receiver, "Popup Receiver");
    await receiver.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(
      receiver.getByRole("heading", { name: "Make yourself at home." }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Popup Receiver/ }).click();
    const bytes = Buffer.from("A file received directly in the popup.");
    await page.getByLabel("Select files", { exact: true }).setInputFiles({
      name: "incoming-notes.txt",
      mimeType: "text/plain",
      buffer: bytes,
    });
    await page
      .getByRole("button", { name: "Send 1 file", exact: true })
      .click();
    const dialog = receiver.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName("Incoming file");
    await expect(dialog).toContainText("incoming-notes.txt");
    await expect(dialog).toContainText("Popup Sender");
    await expect(dialog.getByRole("status")).toHaveText("Awaiting approval");
    await receiver.screenshot({
      path: testInfo.outputPath("incoming-file.png"),
      animations: "disabled",
    });
    const bounds = await dialog.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
      testInfo.project.use.viewport!.width,
    );
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(dialog).toHaveAccessibleName("File received");
    await expect(dialog.getByRole("status")).toHaveText("Completed");
    const downloadEvent = receiver.waitForEvent("download");
    await dialog
      .getByRole("link", { name: "Download incoming-notes.txt", exact: true })
      .click();
    const download = await downloadEvent;
    expect(await readFile((await download.path())!)).toEqual(bytes);
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await expect(receiver.getByRole("dialog")).toHaveCount(0);

    await page.getByLabel("Select files", { exact: true }).setInputFiles({
      name: "rejected-notes.txt",
      mimeType: "text/plain",
      buffer: bytes,
    });
    await page
      .getByRole("button", { name: "Send 1 file", exact: true })
      .click();
    await expect(dialog).toHaveAccessibleName("Incoming file");
    await expect(dialog).toContainText("rejected-notes.txt");
    await dialog
      .getByRole("button", { name: "Reject rejected-notes.txt", exact: true })
      .click();
    await expect(dialog.getByRole("status")).toHaveText("Rejected");
    await expect(dialog.getByRole("link", { name: /Download/ })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await expect(
      receiver.getByRole("heading", { name: "Make yourself at home." }),
    ).toBeVisible();
  } finally {
    await receiverContext.close().catch(() => {});
  }
});

test("nearby devices match Quick Share height and pairing stacks vertically", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await expect(page.locator(".network-pill")).toHaveText("Local session");
  const sockets: ReturnType<typeof io>[] = [];
  try {
    await Promise.all(
      Array.from(
        { length: 12 },
        (_, index) =>
          new Promise<void>((resolve, reject) => {
            const socket = io(new URL("/", page.url()).origin, {
              transports: ["websocket"],
              reconnection: false,
              auth: {
                sessionId: randomUUID(),
                name: `Layout device ${index + 1}`,
                platform: "desktop",
                os: "Test",
                pin: "",
              },
            });
            sockets.push(socket);
            socket.once("welcome", () => resolve());
            socket.once("connect_error", reject);
          }),
      ),
    );
    const widths =
      testInfo.project.name === "mobile"
        ? [390, 320, 760]
        : [1440, 1024, 1920, 800];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of ["/", "/send"]) {
        await page.goto(route);
        await expect(page.locator(".peer-device")).toHaveCount(12);
        for (const name of ["Files", "Text", "Link"]) {
          await page.getByRole("tab", { name, exact: true }).click();
          const share = await page.locator(".share-section").boundingBox();
          const devices = await page.locator(".devices-section").boundingBox();
          if (width > 760)
            expect(
              Math.abs(
                share!.y + share!.height - devices!.y - devices!.height,
              ),
            ).toBeLessThanOrEqual(2);
          const list = page.locator(".devices-section > .device-list");
          const dimensions = await list.evaluate((element) => ({
            height: element.clientHeight,
            content: element.scrollHeight,
          }));
          expect(dimensions.height).toBeGreaterThan(60);
          expect(dimensions.content).toBeGreaterThan(dimensions.height);
          await list.evaluate((element) => {
            element.scrollTop = element.scrollHeight;
          });
          await expect(
            page.getByRole("button", { name: /Layout device 12/ }),
          ).toBeVisible();
          const pairing = page.locator(".pairing-panel.compact");
          await expect(pairing).toHaveCount(route === "/" ? 1 : 0);
          if (route === "/") {
            await expect(
              page.locator(".overview-pairing .pairing-panel.compact"),
            ).toHaveCount(1);
            await expect(
              page.locator(".overview-summary .pairing-panel"),
            ).toHaveCount(0);
            await expect(page.locator(".stats-strip .stat")).toHaveCount(2);
            if (width > 760) {
              const stats = await page.locator(".stats-strip").boundingBox();
              const paired = await pairing.boundingBox();
              expect(stats!.x + stats!.width).toBeLessThan(paired!.x);
              expect(stats!.height).toBeLessThan(paired!.height);
              const heading = await page.locator(".page-heading").boundingBox();
              const pairingArea = await page
                .locator(".overview-pairing")
                .boundingBox();
              expect(Math.abs(heading!.x - share!.x)).toBeLessThanOrEqual(1);
              expect(Math.abs(stats!.x - share!.x)).toBeLessThanOrEqual(1);
              expect(heading!.y + heading!.height).toBeLessThanOrEqual(
                stats!.y,
              );
              expect(stats!.y + stats!.height).toBeLessThanOrEqual(share!.y);
              // Quick share must not wait for the taller pairing column.
              expect(share!.y - stats!.y - stats!.height).toBeLessThanOrEqual(
                32,
              );
              expect(Math.abs(pairingArea!.x - devices!.x)).toBeLessThanOrEqual(
                1,
              );
              expect(pairingArea!.y).toBeLessThan(stats!.y);
              expect(pairingArea!.y + pairingArea!.height).toBeLessThanOrEqual(
                devices!.y,
              );
            }
            await expect(pairing.getByRole("status")).toHaveCount(0);
            const qr = await pairing.locator(".qr-frame").boundingBox();
            const details = await pairing
              .locator(".pairing-details")
              .boundingBox();
            const panel = await pairing.boundingBox();
            expect(qr!.y + qr!.height).toBeLessThanOrEqual(details!.y);
            expect(
              Math.abs(qr!.x + qr!.width / 2 - (panel!.x + panel!.width / 2)),
            ).toBeLessThanOrEqual(2);
            expect(
              await pairing
                .locator("code")
                .evaluate(
                  (element) => element.scrollWidth <= element.clientWidth,
                ),
            ).toBe(true);
          }
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= window.innerWidth,
            ),
          ).toBe(true);
        }
        if (route === "/")
          await page.screenshot({
            path: testInfo.outputPath(`nearby-${width}.png`),
            fullPage: true,
            animations: "disabled",
          });
      }
    }
  } finally {
    sockets.forEach((socket) => socket.disconnect());
  }
});

test("readable typography and sharing controls fit every page", async ({
  page,
}, testInfo) => {
  const widths = testInfo.project.name === "mobile" ? [390, 320] : [1440, 1024];
  const routes = [
    { path: "/", heading: "Your sharing space." },
    { path: "/send", heading: "Send something over." },
    { path: "/receive", heading: "Your inbox." },
    { path: "/history", heading: "A little history." },
    { path: "/settings", heading: "Make yourself at home." },
  ];
  for (const width of widths) {
    await page.setViewportSize({
      width,
      height: testInfo.project.use.viewport!.height,
    });
    for (const theme of ["dark", "light"]) {
      for (const route of routes) {
        await page.goto(route.path);
        await expect(page.locator(".network-pill")).toHaveText("Local session");
        await page.evaluate(
          (value) => (document.documentElement.dataset.theme = value),
          theme,
        );
        await expect(
          page.getByRole("heading", { name: route.heading }),
        ).toBeVisible();
        await expect(page.locator("body")).toHaveCSS("font-size", "16px");
        await expect(page.locator(".sidebar .network-status")).toHaveCount(0);
        await expect(page.locator(".transport-badge")).toContainText("HTTP");
        const contrast = await page.evaluate(() => {
          const probe = document.createElement("span");
          probe.style.color = "var(--muted-soft)";
          probe.style.backgroundColor = "var(--surface-hover)";
          document.body.append(probe);
          const style = getComputedStyle(probe);
          const foreground = style.color;
          const background = style.backgroundColor;
          probe.remove();
          const luminance = (color: string) => {
            const channels = color
              .match(/[\d.]+/g)!
              .slice(0, 3)
              .map(Number)
              .map((channel) => {
                const normalized = channel / 255;
                return normalized <= 0.04045
                  ? normalized / 12.92
                  : ((normalized + 0.055) / 1.055) ** 2.4;
              });
            return (
              channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
            );
          };
          const first = luminance(foreground),
            second = luminance(background);
          return (
            (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
          );
        });
        expect(contrast).toBeGreaterThanOrEqual(4.5);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
        const overflowing = await page
          .locator("main button")
          .evaluateAll((buttons) =>
            buttons
              .filter((button) => {
                const bounds = button.getBoundingClientRect();
                return (
                  bounds.width > 0 &&
                  bounds.height > 0 &&
                  (bounds.left < 0 ||
                    bounds.right > window.innerWidth + 1 ||
                    button.scrollWidth > button.clientWidth + 1)
                );
              })
              .map((button) => button.textContent?.trim()),
          );
        expect(overflowing).toEqual([]);
        if (route.path === "/" || route.path === "/send") {
          for (const label of ["Files", "Text", "Link"]) {
            const tab = page.getByRole("tab", { name: label, exact: true });
            await expect(tab.locator("span")).toHaveText(label);
            await expect(tab.locator("span")).toBeVisible();
            await expect(tab.locator("svg")).toBeVisible();
            await expect(tab).toHaveCSS("font-size", "17px");
          }
          const send = page.getByRole("button", {
            name: "Send over",
            exact: true,
          });
          await expect(send.locator("svg")).toHaveClass(/lucide-arrow-right/);
          const labelBounds = await send.locator("span").boundingBox();
          const iconBounds = await send.locator("svg").boundingBox();
          expect(labelBounds!.x + labelBounds!.width).toBeLessThan(
            iconBounds!.x,
          );
          if (width <= 560) {
            const sendBounds = await send.boundingBox();
            expect(sendBounds!.y).toBeGreaterThanOrEqual(0);
            expect(sendBounds!.y + sendBounds!.height).toBeLessThanOrEqual(
              testInfo.project.use.viewport!.height - 65,
            );
            const help = page.getByRole("button", {
              name: "Help & information",
              exact: true,
            });
            await expect(help).toBeVisible();
            const helpBounds = await help.boundingBox();
            expect(helpBounds!.width).toBeGreaterThanOrEqual(44);
            expect(helpBounds!.height).toBeGreaterThanOrEqual(44);
            await help.click();
            await expect(
              page.getByRole("dialog", { name: "About Setu" }),
            ).toBeVisible();
            await page.getByRole("button", { name: "Close dialog" }).click();
          }
        }
        if (route.path === "/" && theme === "dark") {
          await expect(
            page.getByRole("link", { name: "History", exact: true }),
          ).toHaveCSS("color", "rgb(204, 204, 210)");
        }
        if (route.path === "/") {
          await page.screenshot({
            path: testInfo.outputPath(`readable-${theme}-${width}.png`),
            fullPage: true,
            animations: "disabled",
          });
        }
      }
    }
  }
});
