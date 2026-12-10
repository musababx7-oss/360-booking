// A sky of twinkling stars for dark sections (the home hero, the sign-in pages). 360 Space is "فضاء", outer space.
// Each star twinkles on its own delay and duration, the GSAP approach written as CSS (globals.css, ".star").
// Positions come from a fixed seeded sequence, so the sky is the same on the server and in the browser.
import type { CSSProperties } from "react";

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function makeStars(count: number, seed: number) {
  const rand = seeded(seed);
  return Array.from({ length: count }, () => ({
    x: rand() * 100,
    y: rand() * 100,
    size: rand() < 0.15 ? 3 : rand() < 0.5 ? 2 : 1,
    delay: rand() * 6,
    duration: 2 + rand() * 4,
  }));
}

/** Phones show only the first stars (globals.css, ".star-more"): a lighter sky that is cheaper to draw. */
const PHONE_STARS = 40;

const SKIES = new Map<string, ReturnType<typeof makeStars>>();

export function Starfield({ count = 56, seed = 360 }: { count?: number; seed?: number }) {
  const key = `${count}:${seed}`;
  if (!SKIES.has(key)) SKIES.set(key, makeStars(count, seed));
  return (
    <>
      {SKIES.get(key)!.map((s, i) => (
        <span key={i} aria-hidden className={i < PHONE_STARS ? "star" : "star star-more"} style={{
          insetInlineStart: `${s.x}%`, top: `${s.y}%`, width: s.size, height: s.size,
          animationDelay: `${s.delay}s`, animationDuration: `${s.duration}s`,
        } as CSSProperties} />
      ))}
    </>
  );
}
