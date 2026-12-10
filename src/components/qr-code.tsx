import { QRCodeSVG } from "qrcode.react";
import { useT } from "@/components/lang";

/** Draws a value as a QR code. Dark on white with a quiet zone, so a phone camera reads it from a screen. */
export function QrCode({ value, size = 256 }: { value: string; size?: number }) {
  const t = useT();
  return <QRCodeSVG value={value} size={size} level="M" marginSize={2} fgColor="#231F20" bgColor="#FFFFFF" title={t("شيفرة الدخول", "Entry code")} className="h-auto w-full" style={{ maxWidth: size }} />;
}
