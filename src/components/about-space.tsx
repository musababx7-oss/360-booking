// About the place, from what Tanmia 360 publishes on tanmia360.org: where it is, what happens there, and the
// Hanging Garden project. The photos are Tanmia's own (public/space).
import Image from "next/image";
import { MapPinIcon, PresentationIcon, SproutIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { tr, type Lang } from "@/lib/i18n";

const MAP = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("Berenice University, Benghazi, Libya");

export function AboutSpace({ lang }: { lang: Lang }) {
  const facts = [
    {
      icon: MapPinIcon,
      title: tr(lang, "أين نحن", "Where we are"),
      text: tr(lang, "الرحبة (أرض بن علي)، بجوار الطريق الدائري الثالث، بجانب جامعة برنيق، بنغازي.",
        "Alrahaba (Bin Ali Land), by the Third Ring Road, next to Berenice University, Benghazi."),
    },
    {
      icon: PresentationIcon,
      title: tr(lang, "مكان للتعلّم واللقاء", "A place to learn and meet"),
      text: tr(lang, "يستضيف المبنى ورشًا ولقاءات تنمية 360، منها أسبوع تدريبي عن دراسات الجدوى للشباب ورواد الأعمال.",
        "The building hosts Tanmia 360 workshops and gatherings, such as a week-long feasibility-study training for young founders."),
    },
    {
      icon: SproutIcon,
      title: tr(lang, "الحديقة المعلّقة", "The Hanging Garden"),
      text: tr(lang, "مشروع لتحويل المساحة الخارجية للمبنى إلى بيئة خضراء، صمّمه معماريون شباب من بنغازي عبر مسابقة.",
        "A project to turn the building's outdoor space into a green place, designed by young Benghazi architects through a competition."),
    },
  ];
  return (
    <section className="mx-auto max-w-6xl px-4 pt-20" aria-labelledby="about">
      <div className="grid items-center gap-10 lg:grid-cols-2">
        <div className="relative">
          <Image src="/space/hall-event.jpg" alt={tr(lang, "قاعة فضاء 360 ممتلئة بالحضور في إحدى فعاليات تنمية 360", "The 360 Space hall full of people at a Tanmia 360 event")}
            width={1600} height={1067} sizes="(min-width: 1024px) 576px, 100vw" className="aspect-[4/3] w-full rounded-2xl object-cover" />
          <div className="brand-ring absolute -bottom-8 -end-4 hidden size-40 overflow-hidden bg-ink sm:block">
            <Image src="/space/phone-booking.jpg" alt={tr(lang, "عضو يحجز من هاتفه", "A member booking on their phone")}
              width={1000} height={1110} sizes="160px" className="size-full object-cover" />
          </div>
        </div>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <p className="text-sm font-bold text-primary">{tr(lang, "عن المكان", "About the place")}</p>
            <h2 id="about" className="text-3xl">{tr(lang, "فضاء 360: بيت تنمية 360 في بنغازي", "360 Space: Tanmia 360's home in Benghazi")}</h2>
            <p className="font-light text-muted-foreground">
              {tr(lang, "المبنى الذي تعمل منه تنمية 360، مفتوح الآن للعمل والدراسة والاجتماعات.",
                "The building Tanmia 360 works from, now open for work, study and meetings.")}
            </p>
          </div>
          <ul className="flex flex-col gap-5">
            {facts.map((f) => (
              <li key={f.title} className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-tint"><f.icon className="size-5 text-primary" aria-hidden /></span>
                <div className="flex flex-col gap-1">
                  <h3 className="text-lg">{f.title}</h3>
                  <p className="font-light text-muted-foreground">{f.text}</p>
                </div>
              </li>
            ))}
          </ul>
          <Button variant="outline" className="self-start" nativeButton={false} render={<a href={MAP} target="_blank" rel="noopener noreferrer" />}>
            <MapPinIcon data-icon="inline-start" />{tr(lang, "افتح الموقع على الخريطة", "Open on the map")}
          </Button>
        </div>
      </div>
    </section>
  );
}
