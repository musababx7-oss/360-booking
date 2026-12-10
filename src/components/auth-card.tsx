import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { FadeUp } from "@/components/motion";
import { BlackHole, blackHoleScene } from "@/components/black-hole";
import { Planet } from "@/components/planet";
import { Starfield } from "@/components/starfield";

type Props = { title: string; description?: string; children: React.ReactNode; footer?: React.ReactNode; space?: boolean };

/** The frame of the sign-in, sign-up and verify pages. With `space`, the form sits under the red planet in a starry sky. */
export function AuthCard({ title, description, children, footer, space }: Props) {
  const card = (
    <Card className={space ? "rounded-[2rem] bg-white/95 shadow-soft" : "shadow-soft"}>
      <CardHeader>
        <CardTitle className="text-2xl">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
      {/* Links in the footer get a finger-sized tap area without moving the text. */}
      {footer && <CardFooter className="justify-center text-sm [&_a]:-my-3.5 [&_a]:inline-block [&_a]:py-3.5">{footer}</CardFooter>}
    </Card>
  );
  if (!space) return <div className="mx-auto flex max-w-md flex-col px-4 py-16"><FadeUp>{card}</FadeUp></div>;

  // 360 Space is "فضاء", outer space: a big red planet fills the middle of a starry sky, its ring and asteroid
  // reaching past the form, and the form floats in front of it. On arrival it plays like a short space scene:
  // the stars come up, the planet approaches out of the dark, its ring unfolds, the asteroid joins its orbit,
  // then the form lands (globals.css, "space-fade", "auth-planet", "bp-ring-in", "planet-card").
  // After signing in, a black hole swallows the form, the planet and the sky (black-hole.tsx, data-bh parts).
  return (
    <section className={`${blackHoleScene} relative isolate flex min-h-[calc(100dvh-4rem)] flex-col items-center justify-center overflow-hidden bg-ink px-4 py-12`}>
      <div aria-hidden data-bh="sky" className="space-fade absolute inset-0 -z-10">
        <Starfield count={110} seed={7} />
        <span className="nebula" />
        <span className="comet" />
      </div>
      {/* Behind the planet and the form until it swallows them. */}
      <BlackHole />
      {/* Centred on the screen even when it is wider than a phone (left/translate, not grid, so RTL cannot shift it). */}
      <div aria-hidden data-bh="planet" className="pointer-events-none absolute left-1/2 top-1/2 -z-10 -translate-x-1/2 -translate-y-1/2">
        <div className="auth-planet">
          <Planet id="auth-planet" className="bp-float size-[min(200vw,780px)] sm:size-[min(115vw,900px)]" />
        </div>
      </div>
      <div data-bh="card" className="relative w-full max-w-md">
        <div className="planet-card relative">
          <div className="d-aura d-aura-glow block text-brand" style={{ "--aura-radius": "2rem" } as React.CSSProperties}>{card}</div>
        </div>
      </div>
    </section>
  );
}
