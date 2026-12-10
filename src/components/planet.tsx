// The red planet of 360 Space (فضاء = outer space), shown in the home hero and on the sign-in pages.
// A shaded sphere with drifting cloud bands, craters and a polar cap, a glowing atmosphere, a tilted ring,
// and a rocky asteroid that tumbles along a tilted orbit. The asteroid and the ring each come in a back half
// (drawn before the planet) and a front half (drawn after it), so they truly pass behind and in front of it.
//
// Built as a stack of still SVG layers, and every moving part is a whole layer moved with transform or opacity
// (globals.css, "bp-"). Nothing inside an SVG animates, so the browser draws each layer once and the GPU only
// moves them: smooth on phones too. Decorative only.
import { cn } from "@/lib/utils";

const BOX = "0 0 400 400";

/** One half of the tilted ring. The tilt is the wrapper's CSS rotate, so the ring can unfold in its own frame. */
function RingHalf({ id, half }: { id: string; half: "back" | "front" }) {
  const back = half === "back";
  return (
    <div className="absolute inset-0 -rotate-18">
      <div className="bp-ring-in size-full">
        <svg viewBox={BOX} className={cn("size-full", back && "opacity-55")}>
          <defs>
            <linearGradient id={`${id}-ring-${half}`} x1="0" x2="1">
              <stop offset="0%" stopColor="#fdecec" stopOpacity="0.15" />
              <stop offset="50%" stopColor="#fdecec" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#fdecec" stopOpacity="0.15" />
            </linearGradient>
            {/* The far half of the ring is above the centre line, the near half below it. */}
            <clipPath id={`${id}-clip-${half}`}><rect x="-50" y={back ? -50 : 200} width="500" height="250" /></clipPath>
          </defs>
          <g clipPath={`url(#${id}-clip-${half})`}>
            <ellipse cx="200" cy="200" rx="185" ry="38" fill="none" stroke={`url(#${id}-ring-${half})`} strokeWidth="10" />
            <ellipse cx="200" cy="200" rx="160" ry="30" fill="none" stroke="#fdecec" strokeWidth="2" opacity={back ? 0.35 : 0.6} />
          </g>
        </svg>
      </div>
    </div>
  );
}

/** The asteroid on its tilted orbit. Both copies fly the same lap; the back one shows on the far half, the front one on the near half. */
function Asteroid({ id, half }: { id: string; half: "back" | "front" }) {
  return (
    <div className="absolute inset-0 -rotate-18">
      <div className={cn("bp-orbiter size-full", half === "back" && "opacity-80")}>
        <div className={cn("absolute start-[46%] top-[46%] size-[8%]", half === "back" ? "bp-far" : "bp-near")}>
          <svg viewBox="-16 -16 32 32" className="bp-tumble size-full">
            <defs>
              <radialGradient id={`${id}-rock-${half}`} cx="35%" cy="30%" r="75%">
                <stop offset="0%" stopColor="#d6cfcf" />
                <stop offset="55%" stopColor="#8a8283" />
                <stop offset="100%" stopColor="#3b3536" />
              </radialGradient>
            </defs>
            <path d="M-14 -4 L-9 -13 L1 -15 L11 -10 L15 -1 L12 9 L3 14 L-8 12 L-15 5 Z" fill={`url(#${id}-rock-${half})`} />
            <path d="M-9 -13 L1 -15 L11 -10 L4 -8 L-4 -9 Z" fill="#fff" opacity="0.18" />
            <circle cx="-4" cy="-3" r="3.2" fill="#3b3536" opacity="0.7" />
            <circle cx="6" cy="5" r="2.4" fill="#3b3536" opacity="0.6" />
            <circle cx="5" cy="-7" r="1.5" fill="#3b3536" opacity="0.5" />
            <circle cx="-8" cy="6" r="1.2" fill="#3b3536" opacity="0.5" />
          </svg>
        </div>
      </div>
    </div>
  );
}

const BAND = (
  <>
    <path d="M70 150 C120 138 170 162 220 150 S300 140 310 150 L310 162 C260 172 210 150 160 166 S90 170 70 162Z" fill="#fdecec" />
    <path d="M70 205 C130 192 180 222 240 205 S300 198 310 205 L310 214 C250 226 200 206 140 220 S90 220 70 214Z" fill="#2a0507" />
    <path d="M70 248 C110 240 160 258 210 246 S290 240 310 248 L310 256 C270 266 220 250 170 262 S100 262 70 256Z" fill="#fdecec" />
  </>
);

export function Planet({ id = "bp", className }: { id?: string; className?: string }) {
  const u = (name: string) => `url(#${id}-${name})`;
  return (
    <div aria-hidden className={cn("relative", className)}>
      {/* The atmosphere: flares once on the sign-in pages, then breathes. */}
      <div className="bp-flare absolute inset-0">
        <svg viewBox={BOX} className="bp-pulse size-full">
          <defs>
            <radialGradient id={`${id}-glow`} cx="50%" cy="50%" r="50%">
              <stop offset="60%" stopColor="#ed1c24" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#ed1c24" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="200" cy="200" r="150" fill={u("glow")} />
        </svg>
      </div>

      {/* Behind the planet: the far halves of the ring and of the asteroid's path. */}
      <RingHalf id={id} half="back" />
      <Asteroid id={id} half="back" />

      <svg viewBox={BOX} className="absolute inset-0 size-full">
        <defs>
          <radialGradient id={`${id}-body`} cx="38%" cy="32%" r="75%">
            <stop offset="0%" stopColor="#ff8a8f" />
            <stop offset="35%" stopColor="#ed1c24" />
            <stop offset="75%" stopColor="#770e12" />
            <stop offset="100%" stopColor="#2a0507" />
          </radialGradient>
        </defs>
        <circle cx="200" cy="200" r="110" fill={u("body")} />
      </svg>

      {/* Cloud bands drift sideways inside the disc; the band is drawn twice so the loop is seamless. */}
      <div className="absolute start-[22.5%] top-[22.5%] size-[55%] overflow-hidden rounded-full">
        <svg viewBox="90 90 220 220" overflow="visible" className="bp-bands size-full opacity-35">
          {BAND}
          <g transform="translate(220 0)">{BAND}</g>
        </svg>
      </div>

      <svg viewBox={BOX} className="absolute inset-0 size-full">
        <defs>
          <radialGradient id={`${id}-shade`} cx="30%" cy="28%" r="80%">
            <stop offset="55%" stopColor="#000" stopOpacity="0" />
            <stop offset="100%" stopColor="#000" stopOpacity="0.65" />
          </radialGradient>
          <clipPath id={`${id}-clip`}><circle cx="200" cy="200" r="110" /></clipPath>
        </defs>
        <g clipPath={u("clip")}>
          {/* Craters, each with a lit rim on the sunny side. */}
          {[[165, 175, 9], [235, 232, 13], [250, 160, 6], [185, 262, 5], [140, 222, 4]].map(([x, y, r]) => (
            <g key={`${x}-${y}`}>
              <circle cx={x} cy={y} r={r} fill="#2a0507" opacity="0.4" />
              <circle cx={x - r * 0.25} cy={y - r * 0.25} r={r * 0.75} fill="none" stroke="#ff8a8f" strokeWidth="1" opacity="0.35" />
            </g>
          ))}
          <ellipse cx="200" cy="96" rx="60" ry="14" fill="#fdecec" opacity="0.3" />
          <circle cx="200" cy="200" r="110" fill={u("shade")} />
          <ellipse cx="160" cy="150" rx="38" ry="22" fill="#fff" opacity="0.18" transform="rotate(-30 160 150)" />
        </g>
        <circle cx="200" cy="200" r="111" fill="none" stroke="#ff8a8f" strokeWidth="1.5" opacity="0.35" />
      </svg>

      {/* In front of the planet: the near halves. */}
      <RingHalf id={id} half="front" />
      <Asteroid id={id} half="front" />
    </div>
  );
}
