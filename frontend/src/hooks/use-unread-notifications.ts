"use client";

import * as React from "react";
import { useAuth } from "@/auth/AuthProvider";
import {
  getUnreadNotificationCount,
  subscribeNotificationsChanged,
} from "@/lib/api/notifications";

export function useUnreadNotificationsCount(): number {
  const { profile, loading: authLoading } = useAuth();
  const [unreadCount, setUnreadCount] = React.useState(0);

  React.useEffect(() => {
    if (authLoading || !profile) return;

    let active = true;

    const loadCount = () => {
      void getUnreadNotificationCount()
        .then((count) => {
          if (active) setUnreadCount(count);
        })
        .catch(() => {
          // Non-fatal in persistent shell
        });
    };

    const timer = window.setTimeout(loadCount, 0);
    const unsubscribe = subscribeNotificationsChanged(loadCount);

    const onFocus = () => loadCount();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        loadCount();
      }
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      active = false;
      window.clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [authLoading, profile]);

  if (authLoading || !profile) {
    return 0;
  }

  return unreadCount;
}
