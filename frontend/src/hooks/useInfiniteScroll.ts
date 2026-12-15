import { type RefObject, useEffect, useRef } from 'react';

/**
 * Calls `onReach` whenever the watched element is within 600px of the visible
 * area. When `enabled` flips back to true after a load and the element is still
 * near the screen (a tall window), it fires again, so the page fills up on its own.
 */
export function useInfiniteScroll(
  target: RefObject<Element | null>,
  enabled: boolean,
  onReach: () => void,
) {
  const latest = useRef(onReach);
  useEffect(() => {
    latest.current = onReach;
  });

  useEffect(() => {
    const element = target.current;
    if (!element || !enabled) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) latest.current();
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [target, enabled]);
}
