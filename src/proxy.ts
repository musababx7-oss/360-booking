// Serves every page in the visitor's language without changing the link: /plans is answered by /en/plans or /ar/plans.
import { NextResponse, type NextRequest } from "next/server";
import { LANG_COOKIE, pickLang } from "@/lib/i18n";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (/^\/(ar|en)(\/|$)/.test(pathname)) return NextResponse.next();
  const lang = pickLang(request.cookies.get(LANG_COOKIE)?.value, request.headers.get("accept-language"));
  const url = request.nextUrl.clone();
  url.pathname = `/${lang}${pathname === "/" ? "" : pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  // Pages only: not the API, Next's own files or static files such as images and the favicon.
  matcher: ["/((?!api|_next|.*\\..*).*)"],
};
