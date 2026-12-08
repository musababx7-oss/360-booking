import Link from "next/link";
import { CalendarCheckIcon, NfcIcon, UsersIcon } from "lucide-react";
import { Hero } from "@/components/hero";
import { HomePlans } from "@/components/plans-grid";
import { Button } from "@/components/ui/button";

const steps = [
  { icon: CalendarCheckIcon, title: "احجز من هاتفك", text: "اختر خطة يومية أو شهرية، أو قاعة بالساعة، وادفع إلكترونيًا أو نقدًا في الاستقبال." },
  { icon: NfcIcon, title: "ادخل بلمسة", text: "المس بطاقة الدخول بهاتفك المفعّل، أو اعرض رمزك المتغير على الاستقبال." },
  { icon: UsersIcon, title: "ادعُ ضيوفك", text: "أرسل دعوة لمن يحضر اجتماعك في القاعة، وتصله بطاقة دخول خاصة به." },
];

export default function Home() {
  return (
    <>
      <Hero />
      <section className="mx-auto max-w-6xl px-4 pt-20" aria-labelledby="how">
        <h2 id="how" className="text-3xl">كيف يعمل فضاء 360</h2>
        <div className="mt-8 grid gap-6 sm:grid-cols-3">
          {steps.map((s) => (
            <div key={s.title} className="flex flex-col gap-3">
              <span className="brand-ring grid size-16 place-items-center !border-4"><s.icon className="size-6 text-primary" aria-hidden /></span>
              <h3 className="text-xl">{s.title}</h3>
              <p className="font-light text-muted-foreground">{s.text}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-4 pt-20" aria-labelledby="plans">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <h2 id="plans" className="text-3xl">الخطط والأسعار</h2>
          <Button variant="link" nativeButton={false} render={<Link href="/plans" />}>كل التفاصيل</Button>
        </div>
        <HomePlans />
      </section>
    </>
  );
}
