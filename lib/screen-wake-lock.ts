export function createScreenWakeLockController(
  onWarning: (message: string) => void,
) {
  let desired = false;
  let disposed = false;
  let requesting = false;
  let lock: WakeLockSentinel | null = null;
  let graceTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  const warnings = new Set<string>();

  function warn(message: string) {
    if (disposed) {
      console.warn(message);
    } else if (!warnings.has(message)) {
      warnings.add(message);
      onWarning(message);
    }
  }

  async function release(sentinel: WakeLockSentinel) {
    try {
      await sentinel.release();
    } catch (error) {
      warn(
        `Could not release the screen wake lock: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async function acquire() {
    if (
      disposed ||
      !desired ||
      document.visibilityState !== "visible" ||
      requesting ||
      (lock && !lock.released)
    )
      return;
    if (!window.isSecureContext) {
      warn(
        "Screen keep-awake requires trusted HTTPS on this device. Keep the tab open and disable automatic screen locking manually.",
      );
      return;
    }
    if (!("wakeLock" in navigator)) {
      warn(
        "This browser does not support screen keep-awake. Disable automatic screen locking manually during transfers.",
      );
      return;
    }
    requesting = true;
    try {
      const acquired = await navigator.wakeLock.request("screen");
      if (disposed || !desired || document.visibilityState !== "visible") {
        await release(acquired);
        return;
      }
      lock = acquired;
      acquired.addEventListener("release", () => {
        if (lock !== acquired) return;
        lock = null;
        if (!disposed && desired && document.visibilityState === "visible") {
          clearTimeout(retryTimer);
          retryTimer = setTimeout(() => void acquire(), 1000);
        }
      });
    } catch (error) {
      warn(
        `Screen keep-awake was blocked: ${error instanceof Error ? error.message : String(error)}. Keep this tab visible and check browser permissions or battery-saving settings.`,
      );
    } finally {
      requesting = false;
    }
  }

  const onVisible = () => void acquire();
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pageshow", onVisible);

  return {
    update(active: boolean) {
      clearTimeout(graceTimer);
      if (disposed) return;
      if (active) {
        desired = true;
        void acquire();
      } else if (desired) {
        graceTimer = setTimeout(
          () => {
            desired = false;
            clearTimeout(retryTimer);
            const current = lock;
            lock = null;
            if (current) void release(current);
          },
          5 * 60 * 1000,
        );
      }
    },
    stop() {
      disposed = true;
      desired = false;
      clearTimeout(graceTimer);
      clearTimeout(retryTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
      const current = lock;
      lock = null;
      if (current) void release(current);
    },
  };
}
