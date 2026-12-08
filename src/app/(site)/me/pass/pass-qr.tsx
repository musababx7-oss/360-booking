import { QRCodeSVG } from "qrcode.react";

// Draws the pass token as a QR code for reception's scanner. Dark on white with a quiet zone, so it scans from a phone screen.
export function PassQr({ value }: { value: string }) {
  return <QRCodeSVG value={value} size={256} level="M" marginSize={2} fgColor="#231F20" bgColor="#FFFFFF" title="شيفرة الدخول" className="size-64" />;
}
