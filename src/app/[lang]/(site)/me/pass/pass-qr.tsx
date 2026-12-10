import { QRCodeSVG } from "qrcode.react";
import { useT } from "@/components/lang";

// Draws the pass token as a QR code for reception's scanner. Dark on white with a quiet zone, so it scans from a phone screen.
export function PassQr({ value }: { value: string }) {
  const t = useT();
  return <QRCodeSVG value={value} size={256} level="M" marginSize={2} fgColor="#231F20" bgColor="#FFFFFF" title={t("شيفرة الدخول", "Entry code")} className="size-64" />;
}
