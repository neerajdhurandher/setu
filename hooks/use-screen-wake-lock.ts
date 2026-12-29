"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { createScreenWakeLockController } from "@/lib/screen-wake-lock";

export function useScreenWakeLock(
  active: boolean,
  onWarning: (message: string) => void,
) {
  const controller = useRef<ReturnType<
    typeof createScreenWakeLockController
  > | null>(null);
  const warn = useEffectEvent(onWarning);

  useEffect(() => {
    const current = createScreenWakeLockController(warn);
    controller.current = current;
    return () => {
      current.stop();
      controller.current = null;
    };
  }, []);

  useEffect(() => {
    controller.current?.update(active);
  }, [active]);
}
