// Interface movement in plain CSS: elements rise into place, lists arrive one after another.
// CSS runs on first paint, so content never waits for JavaScript to become visible.
// With "reduce motion" on, everything simply appears where it belongs (see globals.css).
import type { CSSProperties, HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type DivProps = HTMLAttributes<HTMLDivElement>;

export function FadeUp({ delay = 0, className, style, ...props }: DivProps & { delay?: number }) {
  return <div className={cn("rise", className)} style={{ ...style, animationDelay: `${delay}s` } as CSSProperties} {...props} />;
}

export function Stagger({ className, ...props }: DivProps) {
  return <div className={cn("stagger", className)} {...props} />;
}

export function StaggerItem({ className, ...props }: DivProps) {
  return <div className={cn("rise", className)} {...props} />;
}
