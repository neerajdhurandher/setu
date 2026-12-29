import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createScreenWakeLockController } from "../lib/screen-wake-lock";

class ScreenLock extends EventTarget {
  released = false;

  async release() {
    this.released = true;
    this.dispatchEvent(new Event("release"));
  }
}

let browserDocument: EventTarget & { visibilityState: string };
let browserWindow: EventTarget & { isSecureContext: boolean };
let browserNavigator: { wakeLock: { request: () => Promise<ScreenLock> } };
let requests: number;
let locks: ScreenLock[];
let warnings: string[];
const originals = new Map<string, PropertyDescriptor | undefined>();
let controller: ReturnType<typeof createScreenWakeLockController>;

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  requests = 0;
  locks = [];
  warnings = [];
  browserDocument = Object.assign(new EventTarget(), {
    visibilityState: "visible",
  });
  browserWindow = Object.assign(new EventTarget(), { isSecureContext: true });
  browserNavigator = {
    wakeLock: {
      async request() {
        requests++;
        const lock = new ScreenLock();
        locks.push(lock);
        return lock;
      },
    },
  };
  for (const [key, value] of [
    ["document", browserDocument],
    ["window", browserWindow],
    ["navigator", browserNavigator],
  ] as const) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  controller = createScreenWakeLockController((message) =>
    warnings.push(message),
  );
});

afterEach(() => {
  controller.stop();
  mock.timers.reset();
  for (const [key, original] of originals) {
    if (original) Object.defineProperty(globalThis, key, original);
    else Reflect.deleteProperty(globalThis, key);
  }
  originals.clear();
});

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
}

test("keeps both devices awake beyond five minutes of transfer and for exactly five minutes afterward", async () => {
  const receiver = createScreenWakeLockController((message) =>
    warnings.push(message),
  );
  try {
    controller.update(true);
    receiver.update(true);
    await settle();
    assert.equal(requests, 2);
    mock.timers.tick(6 * 60 * 1000);
    assert(locks.every((lock) => !lock.released));
    controller.update(false);
    receiver.update(false);
    mock.timers.tick(5 * 60 * 1000 - 1);
    assert(locks.every((lock) => !lock.released));
    mock.timers.tick(1);
    await settle();
    assert(locks.every((lock) => lock.released));
    assert.deepEqual(warnings, []);
  } finally {
    receiver.stop();
  }
});

test("a new transfer cancels the grace deadline without dropping the existing lock", async () => {
  controller.update(true);
  await settle();
  controller.update(false);
  mock.timers.tick(4 * 60 * 1000);
  controller.update(true);
  mock.timers.tick(6 * 60 * 1000);
  assert.equal(requests, 1);
  assert.equal(locks[0].released, false);
  controller.update(false);
  mock.timers.tick(5 * 60 * 1000);
  await settle();
  assert.equal(locks[0].released, true);
});

test("re-acquires an unexpectedly released lock without needing transfer progress", async () => {
  controller.update(true);
  await settle();
  await locks[0].release();
  mock.timers.tick(1000);
  await settle();
  assert.equal(requests, 2);
  assert.equal(locks[1].released, false);
});

test("returning to a visible tab re-acquires the lock during the grace period", async () => {
  controller.update(true);
  await settle();
  controller.update(false);
  browserDocument.visibilityState = "hidden";
  await locks[0].release();
  mock.timers.tick(1000);
  assert.equal(requests, 1);
  browserDocument.visibilityState = "visible";
  browserDocument.dispatchEvent(new Event("visibilitychange"));
  await settle();
  assert.equal(requests, 2);
  mock.timers.tick(5 * 60 * 1000 - 1000);
  await settle();
  assert.equal(locks[1].released, true);
});

test("HTTP and unsupported browsers report limitations rather than claiming the screen is protected", async () => {
  browserWindow.isSecureContext = false;
  controller.update(true);
  await settle();
  assert.equal(requests, 0);
  assert.match(warnings[0], /trusted HTTPS/);
  browserDocument.dispatchEvent(new Event("visibilitychange"));
  await settle();
  assert.equal(warnings.length, 1);
  browserWindow.isSecureContext = true;
  Reflect.deleteProperty(browserNavigator, "wakeLock");
  browserWindow.dispatchEvent(new Event("pageshow"));
  await settle();
  assert.match(warnings[1], /does not support/);
});

test("denied requests are reported and can be retried when the tab becomes visible again", async () => {
  const request = browserNavigator.wakeLock.request;
  browserNavigator.wakeLock.request = async () => {
    throw new Error("Permission denied");
  };
  controller.update(true);
  await settle();
  assert.match(warnings[0], /Permission denied/);
  browserNavigator.wakeLock.request = request;
  browserDocument.dispatchEvent(new Event("visibilitychange"));
  await settle();
  assert.equal(requests, 1);
  assert.equal(locks[0].released, false);
});

test("an acquisition that resolves after unmount is released immediately", async () => {
  let resolve!: (lock: ScreenLock) => void;
  browserNavigator.wakeLock.request = () =>
    new Promise((yes) => {
      resolve = yes;
    });
  controller.update(true);
  controller.stop();
  const lock = new ScreenLock();
  resolve(lock);
  await settle();
  assert.equal(lock.released, true);
  mock.timers.tick(10 * 60 * 1000);
  assert.equal(requests, 0);
});
