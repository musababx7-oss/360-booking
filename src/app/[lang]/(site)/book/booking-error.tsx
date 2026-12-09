import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ApiError, errorText } from "@/lib/api";
import { useT } from "@/components/lang";

/** A refused booking, with the way forward when there is one. */
export function BookingError({ error }: { error: unknown }) {
  const t = useT();
  const code = error instanceof ApiError ? error.code : "";
  return (
    <Alert variant="destructive">
      <AlertDescription>
        {errorText(error)}{" "}
        {code === "not_verified" && <Link className="font-bold underline" href="/verify?next=/book">{t("أكّد الآن", "Verify now")}</Link>}
        {(code === "subscription_inactive" || code === "outside_subscription") && <Link className="font-bold underline" href="/me">{t("اشتراكاتي", "My subscriptions")}</Link>}
      </AlertDescription>
    </Alert>
  );
}
