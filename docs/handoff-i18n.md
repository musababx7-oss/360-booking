# Handoff: English for the whole site (from ag-69 to ag-67)

## The user's decisions (2026-12-09)
- One session (you, now) does all of it.
- Language button in the header, choice kept in a cookie `lang`; links do not change.
- Default when there is no cookie: the browser's language (Arabic browser -> Arabic, otherwise English).
- Everything: visitor, member, reception and manager pages, the assistant panel, OTP WhatsApp/SMS and email texts in the user's language, page direction flips to LTR for English.
- Data the manager types (plan and space names, contract text) stays as typed for now.
- Claude writes the English itself; no review file for the user.
- Nothing is pushed to GitHub until the user says so (the assistant work is also not pushed yet).

## Done
- `src/lib/i18n.ts`: `Lang`, `LANGS`, `pickLang(cookie, acceptLanguage)`, `cookieLang(header)`, `currentLang()` (browser only), `tr(lang, ar, en)`, `dirOf`.
- `src/proxy.ts`: rewrites every page request to `/ar/...` or `/en/...` (not /api, /_next or files). The URL the user sees is unchanged.
- Pages moved with `git mv`: `src/app/(site)` -> `src/app/[lang]/(site)`, `src/app/(desk)` -> `src/app/[lang]/(desk)`, `src/app/layout.tsx` -> `src/app/[lang]/layout.tsx` (sets `lang`/`dir`, `LangProvider`, translated metadata, `generateStaticParams` for ar/en). `globals.css`, `favicon.ico` and `api/` stay in `src/app`.
- `src/components/lang.tsx`: `LangProvider`, `useLang()`, `useT()` -> `t("عربي", "English")`, `useFormat()` -> `{ dateLong, dateShort, time, money }` in the page language, `LangSwitch` button (sets the cookie and reloads).
- `src/lib/format.ts`: every formatter takes an optional `lang` (default "ar"); money is "LYD" in English.

## Open right now
- `tsc` fails in `src/app/[lang]/layout.tsx` with `'"/[lang]"' does not satisfy the constraint 'LayoutRoutes'` and many `string is not assignable to never`: the generated route types are stale after the move. Run `pnpm exec next typegen` (or start `pnpm dev` once) and re-run tsc before anything else.
- The dev server is stopped (it locked the folders during the move).

## Still to do
1. Translate every client component with `const t = useT()` and `t("…", "…")` next to each Arabic string, and `useFormat()` instead of importing from `@/lib/format`. About 70 files, ~580 Arabic lines in `src/app/[lang]`, `src/components` (not `components/ui`) and `src/lib`. Server `page.tsx` files: read `lang` from `params` and use `tr()` for `metadata`/`generateMetadata`.
2. `src/lib/api.ts`: add an English map next to `AR` and make `arabicError()` return the text for `currentLang()` (errors are shown in the browser only).
3. Put `<LangSwitch />` in `components/site-header.tsx` and in the staff bar in `[lang]/(desk)/layout.tsx`.
4. Assistant: `src/components/assistant/*` strings via `useT()`; on the server, `/assistant/config` should read the language (`cookieLang(c.req.header("cookie"))` / `pickLang`) and return English `SUGGESTIONS` (`src/server/assistant/prompt.ts`) when it is English. The model already answers in the user's language.
5. OTP texts in `src/server/auth.ts` (`sendVerificationOTP`, `sendOTP`): choose Arabic or English from the request's `lang` cookie / Accept-Language if the callback can see the request; otherwise send both languages in one message.
6. Check physical-direction classes (`left-`, `right-`, `ml-`, `pr-`...) and icons that point a direction (arrows, chevrons) so LTR looks right.
7. Check: `pnpm exec tsc --noEmit -p .`, `pnpm exec vitest run` (282 tests passed before this work), `pnpm exec eslint .`, `pnpm build`, then screenshots in both languages (a Playwright script that signs in with the demo accounts is in the backend session's scratchpad; demo password `Demo@2026`).
8. Tell the user when done, then ask before pushing.

## Status (ag-67, 2026-12-09): done
- Every page, the shared components, the assistant panel, error messages (EN map in lib/api.ts), the header and staff bar (LangSwitch) speak both languages.
- Server: assistant suggestions, tool labels and confirmation cards follow the user's language (ToolContext.lang); OTP message text is chosen by the request's cookie or Accept-Language (sending is still dev-only).
- LTR: logical classes; the hero gradient and its opening animation are mirrored for English (globals.css).
- Checks: tsc clean, eslint clean (one old warning in tests), 282/282 tests, build 63 pages, ar/en served by cookie and browser language.
- Not done: screenshots in a browser. Data the manager types stays as typed.
