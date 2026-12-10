import Link from "next/link";
import { CalendarCheckIcon, NfcIcon, UsersIcon } from "lucide-react";
import { AboutSpace } from "@/components/about-space";
import { Hero } from "@/components/hero";
import { HomePlans } from "@/components/plans-grid";
import { Button } from "@/components/ui/button";
import { isLang, tr } from "@/lib/i18n";

const steps = [
  {
    icon: CalendarCheckIcon,
    title: { ar: "احجز من هاتفك", en: "Book from your phone" },
    text: { ar: "اختر خطة يومية أو شهرية، أو قاعة بالساعة، وادفع إلكترونيًا أو نقدًا في الاستقبال.", en: "Pick a daily or monthly plan, or a meeting room by the hour. Pay online or in cash at reception." },
  },
  {
    icon: NfcIcon,
    title: { ar: "ادخل بلمسة", en: "Tap to get in" },
    text: { ar: "امسح الرمز على شاشة الاستقبال بهاتفك المفعّل، أو المس بطاقة الدخول.", en: "Scan the code on reception's screen with your activated phone, or tap the entry card." },
  },
  {
    icon: UsersIcon,
    title: { ar: "ادعُ ضيوفك", en: "Invite your guests" },
    text: { ar: "أرسل دعوة لمن يحضر اجتماعك في القاعة، وتصله بطاقة دخول خاصة به.", en: "Invite the people coming to your meeting and each one gets their own entry pass." },
  },
];

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang: raw } = await params;
  const lang = isLang(raw) ? raw : "ar";
  return (
    <>
      <Hero lang={lang} />
      <section className="mx-auto max-w-6xl px-4 pt-20" aria-labelledby="how">
        <h2 id="how" className="text-3xl">{tr(lang, "كيف يعمل فضاء 360", "How 360 Space works")}</h2>
        <div className="mt-8 grid gap-6 sm:grid-cols-3">
          {steps.map((s) => (
            <div key={s.title.en} className="flex flex-col gap-3">
              <span className="brand-ring grid size-16 place-items-center !border-4"><s.icon className="size-6 text-primary" aria-hidden /></span>
              <h3 className="text-xl">{tr(lang, s.title.ar, s.title.en)}</h3>
              <p className="font-light text-muted-foreground">{tr(lang, s.text.ar, s.text.en)}</p>
            </div>
          ))}
        </div>
      </section>
      <AboutSpace lang={lang} />
      <section className="mx-auto max-w-6xl px-4 pt-20" aria-labelledby="plans">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <h2 id="plans" className="text-3xl">{tr(lang, "الخطط والأسعار", "Plans and prices")}</h2>
          <Button variant="link" nativeButton={false} render={<Link href="/plans" />}>{tr(lang, "كل التفاصيل", "See all details")}</Button>
        </div>
        <HomePlans />
      </section>
    </>
  );
}
