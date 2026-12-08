import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

/** The ID photo reception compares with the face at the door, or the initials when none is on file. */
export function PersonPhoto({ name, photoKey, size = "md" }: { name: string; photoKey: string | null; size?: "md" | "lg" }) {
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("");
  return (
    <Avatar className={cn(size === "lg" ? "size-28 ring-4 ring-brand" : "size-10")}>
      {photoKey && <AvatarImage src={`/api/v1/photos/${photoKey}`} alt={`صورة ${name}`} className="object-cover" />}
      <AvatarFallback className="bg-tint font-bold text-brand-deep">{initials}</AvatarFallback>
    </Avatar>
  );
}

export const Last4 = ({ last4 }: { last4: string | null }) =>
  last4 ? <span className="text-sm text-muted-foreground">الرقم الوطني ••••<span dir="ltr">{last4}</span></span>
    : <span className="text-sm text-destructive">لا يوجد رقم وطني</span>;
