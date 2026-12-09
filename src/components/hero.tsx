// The hero: 360 Space is "فضاء", which also means outer space. Stars twinkle over the dark field, two small planets
// orbit the brand rings, and the line under the title turns through what the space is for.
// Then the red gradient opens and the title rises word by word.
// Pure CSS (globals.css, "hero-*", "star", "orbit"), so it plays on first paint with no JavaScript. The twinkle
// follows the GSAP approach (each star its own delay and duration, fading in and out forever), written as CSS.
// The rotating words and the button glow are daisyUI's text-rotate and aura, included on their own (globals.css).
import type { CSSProperties } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { tr, type Lang } from "@/lib/i18n";

const at = (ms: number) => ({ animationDelay: `${ms}ms` }) as CSSProperties;

/** A fixed seeded sequence, so the stars sit in the same places on the server and in the browser. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = seeded(360);
const STARS = Array.from({ length: 56 }, () => ({
  x: rand() * 100,
  y: rand() * 100,
  size: rand() < 0.15 ? 3 : rand() < 0.5 ? 2 : 1,
  delay: rand() * 6,
  duration: 2 + rand() * 4,
}));

const PURPOSES = {
  ar: ["للعمل", "للدراسة", "للاجتماعات", "للإبداع"],
  en: ["to work", "to study", "to meet", "to create"],
};

export function Hero({ lang }: { lang: Lang }) {
  const title = tr(lang, "مساحتك للعمل في قلب بنغازي", "Your place to work in the heart of Benghazi");
  return (
    <section className="relative isolate overflow-hidden bg-ink text-white">
      <div aria-hidden className="absolute inset-0 -z-20">
        {STARS.map((s, i) => (
          <span key={i} className="star" style={{
            insetInlineStart: `${s.x}%`, top: `${s.y}%`, width: s.size, height: s.size,
            animationDelay: `${s.delay}s`, animationDuration: `${s.duration}s`,
          } as CSSProperties} />
        ))}
        {/* The brand rings are orbits now: a planet travels each one. */}
        <div className="brand-ring absolute -start-16 top-10 size-72 opacity-30">
          <span className="orbit" style={{ animationDuration: "28s" }}><span className="planet size-3" /></span>
        </div>
        <div className="brand-ring absolute start-40 -bottom-24 size-96 opacity-20">
          <span className="orbit orbit-reverse" style={{ animationDuration: "46s" }}><span className="planet size-4" /></span>
        </div>
        <span className="comet" />
      </div>
      <div aria-hidden className="hero-overlay brand-overlay absolute inset-0 -z-10" />
      <div className="mx-auto flex min-h-[min(80dvh,640px)] max-w-6xl flex-col justify-center gap-6 px-4 py-20">
        <p className="hero-rest text-sm font-bold" style={at(850)}>{tr(lang, "فضاء 360 · من تنمية 360", "360 Space · by Tanmia 360")}</p>
        <h1 className="max-w-2xl text-4xl leading-tight text-white sm:text-6xl sm:leading-[1.15]">
          {title.split(" ").map((w, i) => (
            <span key={i} className="hero-word inline-block" style={at(450 + i * 80)}>{w}&nbsp;</span>
          ))}
        </h1>
        <p className="hero-rest text-2xl font-bold sm:text-3xl" style={at(900)}>
          {tr(lang, "فضاء ", "A space ")}
          <span className="d-text-rotate text-tint duration-8000">
            <span>{PURPOSES[lang].map((w) => <span key={w}>{w}</span>)}</span>
          </span>
        </p>
        <p className="hero-rest max-w-xl text-lg font-light" style={at(960)}>
          {tr(lang, "مقعد ليوم واحد أو اشتراك شهري، وقاعات اجتماعات بالساعة. احجز من هاتفك وادخل بلمسة.", "A seat for a day or a monthly plan, and meeting rooms by the hour. Book from your phone and check in with a tap.")}
        </p>
        <div className="hero-rest flex flex-wrap items-center gap-3" style={at(1040)}>
          <div className="d-aura d-aura-glow text-white" style={{ "--aura-radius": "9999px" } as CSSProperties}>
            <Button size="lg" className="bg-white text-primary hover:bg-white" nativeButton={false} render={<Link href="/plans" />}>
              {tr(lang, "اختر خطتك", "Choose your plan")}
            </Button>
          </div>
          <Button size="lg" variant="outline" className="border-white bg-transparent text-white hover:bg-white/10" nativeButton={false} render={<Link href="/book" />}>
            {tr(lang, "احجز قاعة", "Book a meeting room")}
          </Button>
        </div>
      </div>
    </section>
  );
}
