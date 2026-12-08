"use client";
// The hero: a red gradient opens from the right over the photo, then the title rises word by word (GSAP).
import { useRef } from "react";
import Link from "next/link";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { Button } from "@/components/ui/button";

gsap.registerPlugin(useGSAP);

export function Hero() {
  const root = useRef<HTMLElement>(null);

  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.timeline({ defaults: { ease: "power3.out" } })
        .from(".hero-overlay", { clipPath: "inset(0 0 0 100%)", duration: 0.8 })
        .from(".hero-word", { y: 32, opacity: 0, duration: 0.5, stagger: 0.08 }, "-=0.35")
        .from(".hero-rest", { y: 16, opacity: 0, duration: 0.4, stagger: 0.08 }, "-=0.2");
    });
  }, { scope: root });

  const title = "مساحتك للعمل في قلب بنغازي";
  return (
    <section ref={root} className="relative isolate overflow-hidden bg-ink text-white">
      {/* Until there are real photos of the space, a dark field with the brand rings stands in for one. */}
      <div aria-hidden className="absolute inset-0 -z-20">
        <div className="brand-ring absolute -left-16 top-10 size-72 opacity-30" />
        <div className="brand-ring absolute left-40 -bottom-24 size-96 opacity-20" />
      </div>
      <div aria-hidden className="hero-overlay brand-overlay absolute inset-0 -z-10" />
      <div className="mx-auto flex min-h-[min(80dvh,640px)] max-w-6xl flex-col justify-center gap-6 px-4 py-20">
        <p className="hero-rest text-sm font-bold">فضاء 360 · من تنمية 360</p>
        <h1 className="max-w-2xl text-4xl leading-tight text-white sm:text-6xl sm:leading-[1.15]">
          {title.split(" ").map((w, i) => (
            <span key={i} className="hero-word inline-block">{w}&nbsp;</span>
          ))}
        </h1>
        <p className="hero-rest max-w-xl text-lg font-light">
          مقعد ليوم واحد أو اشتراك شهري، وقاعات اجتماعات بالساعة. احجز من هاتفك وادخل بلمسة.
        </p>
        <div className="hero-rest flex flex-wrap gap-3">
          <Button size="lg" className="bg-white text-primary hover:bg-white" nativeButton={false} render={<Link href="/plans" />}>
            اختر خطتك
          </Button>
          <Button size="lg" variant="outline" className="border-white bg-transparent text-white hover:bg-white/10" nativeButton={false} render={<Link href="/book" />}>
            احجز قاعة
          </Button>
        </div>
      </div>
    </section>
  );
}
