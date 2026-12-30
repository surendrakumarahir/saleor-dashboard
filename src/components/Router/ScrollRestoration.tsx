import { type Location } from "history";
import { useEffect, useRef } from "react";

import { history } from "./index";

const MAX_STACK_SIZE = 50;
const MAX_SAVED_POSITIONS = 100;
const RESTORE_TIMEOUT_MS = 8000;
const SCROLL_TOLERANCE_PX = 2;

interface ScrollPosition {
  x: number;
  y: number;
}

const normalizePathname = (pathname: string) =>
  pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;

const getLocationKey = (loc: Pick<Location, "pathname" | "search">) =>
  normalizePathname(loc.pathname) + loc.search;

const getPathnameFromKey = (key: string) => {
  const queryIndex = key.indexOf("?");

  return normalizePathname(queryIndex === -1 ? key : key.slice(0, queryIndex));
};

export const ScrollRestoration = () => {
  const scrollPositionsRef = useRef<Map<string, ScrollPosition>>(new Map());
  const visitedStackRef = useRef<string[]>([getLocationKey(history.location)]);
  const currentLocationRef = useRef<Pick<Location, "pathname" | "search">>({
    pathname: history.location.pathname,
    search: history.location.search,
  });
  const isRestoringRef = useRef(false);
  const cleanupRestoreRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const previousScrollRestoration =
      "scrollRestoration" in window.history ? window.history.scrollRestoration : undefined;

    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }

    const cancelRestore = () => {
      if (cleanupRestoreRef.current) {
        cleanupRestoreRef.current();
        cleanupRestoreRef.current = null;
      }

      isRestoringRef.current = false;
    };

    const savePosition = (key: string, pos: ScrollPosition) => {
      const map = scrollPositionsRef.current;

      if (!map.has(key) && map.size >= MAX_SAVED_POSITIONS) {
        const oldestKey = map.keys().next().value;

        if (oldestKey !== undefined) {
          map.delete(oldestKey);
        }
      }

      map.set(key, pos);
    };

    const restoreScrollPosition = (targetX: number, targetY: number) => {
      cancelRestore();
      isRestoringRef.current = true;

      const tryScroll = () => {
        window.scrollTo({ top: targetY, left: targetX, behavior: "auto" });

        const reachedY = Math.abs(window.scrollY - targetY) <= SCROLL_TOLERANCE_PX;
        const reachedX = Math.abs(window.scrollX - targetX) <= SCROLL_TOLERANCE_PX;

        if (reachedY && reachedX) {
          cancelRestore();

          return true;
        }

        return false;
      };

      if (tryScroll()) {
        return;
      }

      const rafId = window.requestAnimationFrame(() => {
        tryScroll();
      });

      let resizeObserver: ResizeObserver | null = null;

      if (typeof ResizeObserver !== "undefined" && document.body) {
        resizeObserver = new ResizeObserver(() => {
          tryScroll();
        });
        resizeObserver.observe(document.body);
      }

      const stopOnUserInput = () => {
        cancelRestore();
      };

      window.addEventListener("wheel", stopOnUserInput, { passive: true, once: true });
      window.addEventListener("touchstart", stopOnUserInput, { passive: true, once: true });

      const timeoutId = window.setTimeout(() => {
        cancelRestore();
      }, RESTORE_TIMEOUT_MS);

      cleanupRestoreRef.current = () => {
        window.cancelAnimationFrame(rafId);
        resizeObserver?.disconnect();
        window.removeEventListener("wheel", stopOnUserInput);
        window.removeEventListener("touchstart", stopOnUserInput);
        window.clearTimeout(timeoutId);
        isRestoringRef.current = false;
      };
    };

    const handleScroll = () => {
      if (isRestoringRef.current) {
        return;
      }

      const currentKey = getLocationKey(currentLocationRef.current);

      savePosition(currentKey, { x: window.scrollX, y: window.scrollY });
    };

    window.addEventListener("scroll", handleScroll, { passive: true });

    const unlisten = history.listen((nextLocation, action) => {
      const prevLoc = currentLocationRef.current;
      const prevKey = getLocationKey(prevLoc);
      const nextKey = getLocationKey(nextLocation);

      if (prevKey === nextKey) {
        return;
      }

      // Save the outgoing route's scroll before cancelling any pending restore
      if (!isRestoringRef.current && action !== "POP") {
        savePosition(prevKey, { x: window.scrollX, y: window.scrollY });
      }

      currentLocationRef.current = {
        pathname: nextLocation.pathname,
        search: nextLocation.search,
      };

      const stack = visitedStackRef.current;

      const prevPathname = normalizePathname(prevLoc.pathname);
      const nextPathname = normalizePathname(nextLocation.pathname);

      // Same pathname (e.g. opening/closing modals, changing filters/tabs, usePaginationReset):
      // keep current scroll and do NOT cancel an active restoration
      if (prevPathname === nextPathname) {
        if (stack.length > 0) {
          stack[stack.length - 1] = nextKey;
        } else {
          stack.push(nextKey);
        }

        return;
      }

      cancelRestore();

      let existingIndex = stack.lastIndexOf(nextKey);

      // Fallback: if returning to a base list path (e.g. /orders or /customers) from a detail page,
      // match the most recent stack entry with the same pathname (e.g. /orders?asc=false&sort=number)
      if (existingIndex === -1 && nextLocation.search === "") {
        for (let i = stack.length - 1; i >= 0; i -= 1) {
          if (getPathnameFromKey(stack[i]) === nextPathname) {
            existingIndex = i;
            break;
          }
        }
      }

      if (action === "POP" || existingIndex !== -1) {
        const matchedKey = existingIndex !== -1 ? stack[existingIndex] : nextKey;

        if (existingIndex !== -1) {
          stack.splice(existingIndex + 1);
          stack[existingIndex] = nextKey;
        } else {
          stack.push(nextKey);
        }

        const saved =
          scrollPositionsRef.current.get(nextKey) ?? scrollPositionsRef.current.get(matchedKey);

        if (saved && (saved.x > 0 || saved.y > 0)) {
          restoreScrollPosition(saved.x, saved.y);
        } else {
          window.scrollTo({ top: 0, left: 0, behavior: "auto" });
        }

        return;
      }

      if (action === "REPLACE" && stack.length > 0) {
        stack[stack.length - 1] = nextKey;
      } else {
        stack.push(nextKey);

        if (stack.length > MAX_STACK_SIZE) {
          stack.shift();
        }
      }

      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    });

    return () => {
      unlisten();
      window.removeEventListener("scroll", handleScroll);
      cancelRestore();

      if (previousScrollRestoration !== undefined && "scrollRestoration" in window.history) {
        window.history.scrollRestoration = previousScrollRestoration;
      }
    };
  }, []);

  return null;
};
