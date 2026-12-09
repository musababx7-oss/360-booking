"use client";
import { useT } from "@/components/lang";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

/** The member's newest photo, which reception compares with the face at the door, or the initials when none was sent. */
export function PersonPhoto({ name, photoKey, size = "md" }: { name: string; photoKey: string | null; size?: "md" | "lg" }) {
  const t = useT();
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("");
  return (
    <Avatar className={cn(size === "lg" ? "size-28 ring-4 ring-brand" : "size-10")}>
      {photoKey && <AvatarImage src={`/api/v1/photos/${photoKey}`} alt={t(`صورة ${name}`, `Photo of ${name}`)} className="object-cover" />}
      <AvatarFallback className="bg-tint font-bold text-brand-deep">{initials}</AvatarFallback>
    </Avatar>
  );
}

/** Shown under a name when the member has not sent a photo yet. */
export function NoPhoto({ photoKey }: { photoKey: string | null }) {
  const t = useT();
  return photoKey ? null : <span className="text-sm text-destructive">{t("لم يرسل صورته بعد", "No photo sent yet")}</span>;
}
