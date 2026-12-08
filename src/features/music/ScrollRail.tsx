import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "@/shared/icons";

// eslint-disable-next-line react-refresh/only-export-components
export function railEdges(rail: Pick<HTMLElement, "scrollLeft" | "scrollWidth" | "clientWidth">) {
  const max = rail.scrollWidth - rail.clientWidth;
  return { left: rail.scrollLeft > 1, right: rail.scrollLeft < max - 1 };
}

// eslint-disable-next-line react-refresh/only-export-components
export function railTileStep(
  first: Pick<HTMLElement, "offsetLeft" | "offsetWidth">,
  second: Pick<HTMLElement, "offsetLeft"> | null,
) {
  return second ? second.offsetLeft - first.offsetLeft : first.offsetWidth;
}

export function ScrollRail({ label, className, children }: {
  label: string;
  className: string;
  children: ReactNode;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const update = () => setEdges(railEdges(rail));
    update();
    rail.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(rail);
    Array.from(rail.children).forEach((child) => observer?.observe(child));
    return () => {
      rail.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      observer?.disconnect();
    };
  }, [children]);

  const move = (direction: -1 | 1) => {
    const rail = railRef.current;
    const first = rail?.children.item(0);
    const second = rail?.children.item(1);
    if (!rail || !(first instanceof HTMLElement)) return;
    const step = railTileStep(first, second instanceof HTMLElement ? second : null);
    rail.scrollBy({ left: direction * step, behavior: "auto" });
  };

  return (
    <div className="scroll-rail">
      <div id={id} ref={railRef} className={className} role="region" aria-label={label} tabIndex={0}>
        {children}
      </div>
      {edges.left && <button type="button" className="scroll-rail-arrow scroll-rail-left"
        aria-label={`Scroll ${label} left`} aria-controls={id} onClick={() => move(-1)}><ChevronLeftIcon /></button>}
      {edges.right && <button type="button" className="scroll-rail-arrow scroll-rail-right"
        aria-label={`Scroll ${label} right`} aria-controls={id} onClick={() => move(1)}><ChevronRightIcon /></button>}
    </div>
  );
}
