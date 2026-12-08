# Industry practices: booking, payment, check-in (research notes)

Date: 2026-12-07. Sources are vendor help centres, cited inline. Where a vendor's docs said nothing on a topic, this says so; nothing below is guessed. No public docs turned up for Optix, Andcards or Essensys on these topics, and Cobot only had one relevant post.

## 1. Extending an already-paid booking

- **OfficeRnD:** if a paid booking's time, room or price changes, it "creates a credit note and a new invoice". The credit note for the original fee is put against the new invoice, so "the member owes $20 on the new invoice". The original invoice never changes: "After OfficeRnD issues an invoice, OfficeRnD does not change that invoice". Bookings paid partly with credits can't be edited this way. ([777089](https://help-flex.officernd.com/en/articles/777089-cancel-and-edit-invoiced-bookings), [248550](https://help-flex.officernd.com/en/articles/248550-edit-or-cancel-invoiced-or-waived-bookings))
- **Nexudus:** by default it charges a booking after it ends and adds it to a later invoice, so in that mode an extension just changes the amount that hasn't been billed yet. ([invoicing bookings](https://help.nexudus.com/docs/invoicing-bookings.md))

**Pattern:** a paid record is never edited or set back to unpaid. The change is a reversal plus a new charge, and the customer pays only the difference. The paid part stays safe because it lives on its own document.
**For us:** model an extension as a separate charge for the difference (an `extension` payment row) that points to the booking. The original payment stays paid. If the difference goes unpaid, release only the added time.

## 2. Unpaid holds and expiry

- **Nexudus:** admins can require up-front payment for online bookings and set "after how many minutes unpaid bookings should be cancelled". A tentative booking blocks the slot but isn't charged. ([checkout settings](https://help.nexudus.com/docs/checkout-settings), [booking status](https://help.nexudus.com/docs/booking-status))
- **OfficeRnD:** unapproved tentative bookings are cancelled a set number of hours before start, or they "lapse" at start. ([248697](https://help-flex.officernd.com/en/articles/248697))
- **Skedda quotas:** a booking-count limit of 1 "at any given moment" caps how many bookings a user holds at once. When two quotas apply, the stricter one wins, and staff can override them. ([quotas](https://support.skedda.com/en/articles/3184573-quotas))

**Pattern:** the payment window is measured in minutes for bookings. It is a per-space setting, and holds per user are capped.
**For us:** keep `pay_by` and the limit of 1 pending hold per user. Every availability query must treat an expired pending hold as free, not only the code path that expires it lazily. Add a periodic sweep so reports and the reception view stay correct. Use a short window in minutes for room bookings and a longer one for subscriptions. Both are manager settings.

## 3. Cancellation policy

- **OfficeRnD:** a policy is a set of steps, each "hours before the booking" plus a fee %. Cancelling before the first step is free. Cancelling issues a credit note minus the fee. A booking that has a fee applied can't be edited. ([248591](https://help.officernd.com/en/articles/248591-set-up-cancellation-policy), [777089](https://help-flex.officernd.com/en/articles/777089-cancel-and-edit-invoiced-bookings))
- **Nexudus:** "Bookings can't be deleted: cancel them instead." Cancelled bookings stay in a list. For a paid booking the admin chooses a refund, a credit note that becomes account credit, or cancel only. A late fee is subtracted and invoiced separately. Late cancellations can be refused "within a set time of the start". ([approve-and-cancel](https://learn.nexudus.com/platform/operations/bookings/approve-and-cancel.md), [limits](https://learn.nexudus.com/platform/billing/resources/limits.md))

**Pattern:** a cutoff measured back from start time, tiered fees, a refund to account credit by default, and soft-cancel (never delete). Admins can always override.
**For us:** keep "no member cancellation after start" and keeping reversed usage. Add tiered cutoffs before start: free before X hours, then a fee % or credit only. The default refund should go to account credit, and cash refunds should go through reception. Admins and managers must still be able to cancel after start, with a reason.

## 4. No-show auto-release

- **Robin:** the default threshold before an abandoned meeting is released is 10 minutes, and admins can change it. Check-in can open up to 2 hours early (range 10 min to 12 h). Bookings made inside the window are confirmed automatically. A recurring series is dropped after a set number of misses. ([360032675532](https://support.robinpowered.com/hc/en-us/articles/360032675532), [115000114806](https://support.robinpowered.com/hc/en-us/articles/115000114806))
- **Skedda:** the window opens up to 24 h before and closes up to 24 h after start. It has a "log only" mode, and Skedda recommends running it for 48 h before turning on removal. Released bookings are logged as "Cancel … Not checked in". **Paid bookings are never auto-removed.** ([check-in](https://support.skedda.com/en/articles/5242690-check-in))
- **Nexudus:** bookings that aren't checked in within 15 min are cancelled. **Microsoft Teams panels:** the check-in button appears about 20 min before start, and the release delay can be set. ([approve-and-cancel](https://learn.nexudus.com/platform/operations/bookings/approve-and-cancel.md), [MS Learn](https://learn.microsoft.com/en-us/microsoftteams/devices/check-in-and-auto-release))

**Pattern:** a grace period of 10 to 15 minutes, a log-only trial mode, a reason recorded on the cancellation, and no undo (the person rebooks).
**For us:** use a 15 min default. Don't auto-cancel paid bookings: mark them `no_show`, optionally free the room for walk-ins, and keep the money. Auto-release unpaid or credit-funded bookings, and give the credit back only if the policy says so.

## 5. Price snapshots

- **Cobot:** "the price of a booking won't change after it has been made". It uses "the plan that was active when the booking was made". ([Cobot blog](https://blog.cobot.me/a-small-but-helpful-change-for-booking-credits/))
- **OfficeRnD** never changes an invoice once it is issued. **Nexudus** shows a price breakdown when the booking is made, but applies credit "when the booking is charged, not when it's made". ([pricing-and-credit](https://learn.nexudus.com/platform/operations/bookings/pricing-and-credit.md))

**For us:** storing the price at creation matches the industry. Also store the rate and plan id used. Price the extra time of an extension at the rate in force when the extension is made.

## 6. Plan credits and room-hour allowances

- **OfficeRnD:** monthly credits don't roll over ("Any unused amount is lost at the end of that month"). A booking can be partly covered by credits and partly charged at the rate, deductions round up to 15 minutes, and the charge is capped at the day rate. ([248557](https://help-flex.officernd.com/en/articles/248557))
- **Nexudus:** time credit is counted in minutes and expires with the plan's renewal cycle by default. "Only the time over the credit is charged." ([time credits](https://help.nexudus.com/docs/time-credits), [pricing-and-credit](https://learn.nexudus.com/platform/operations/bookings/pricing-and-credit.md))

**Pattern:** no rollover by default, partial coverage plus paid overage, and minutes as the unit. Neither vendor documents how it handles two bookings using credit at the same moment.
**For us:** deduct credit when the booking is made, using a conditional decrement (`UPDATE … WHERE remaining >= n`) or a ledger with a row lock, so two bookings at once can't overspend. Bill any shortfall as overage at the stored rate. No rollover for now.

## 7. Stopping shared check-ins

- **Kisi:** the mobile credential "lives in an app on one registered phone". Anti-passback blocks a second entry until the member scans out, and resets after 12 to 24 h. It also detects tailgating and checks active credentials against paid memberships. ([Kisi](https://www.getkisi.com/blog/membership-sharing))
- **Gyms:** the member's photo appears on the reception screen at swipe-in, staff compare faces, and some use biometrics (with privacy concerns). ([Health Club Management](https://www.healthclubmanagement.co.uk/health-club-management-features/The-fraud-squad/28462), [Zenoti](https://www.zenoti.com/thecheckin/gym-check-in-software-guide))

No vendor publishes a formal penalty ladder. In practice the credential is turned off or access is suspended.
**For us:** our passkey binding is stronger than what's common. Add one open visit per member (anti-passback with auto-close after a set number of hours), a limit on registered passkeys with re-registration approved by an admin, and the member's photo on the reception screen. Penalties: a warning, then a timed suspension (topic 8).

## 8. Suspensions

- **Nexudus:** suspension can trigger automatically when invoices are overdue past a set number of days. Suspended members can still use the portal to pay and aren't invoiced. ([customer suspensions](https://help.nexudus.com/docs/customer-suspensions))
- **GymFlow:** pick a resume date and "the membership resumes automatically", or leave the date off so staff must resume it by hand. ([GymFlow](https://support.gymflow.io/articles/9385315-pause-a-membership))

**For us:** keep automatic reinstatement at `suspendedUntil`. Also allow `suspendedUntil = null` for an indefinite suspension that staff lift by hand. Let suspended members still pay what they owe. Don't restore bookings that were cancelled during the suspension.

## 9. Cash at reception

- **Practice:** count the drawer at the start and end of every shift, reconcile against the cash sales recorded for that shift, and log overages and shortages separately for each drawer. ([Shopify](https://www.shopify.com/retail/balancing-a-cash-drawer))
- **NetSuite** separates tills tied to a register from tills tied to a cashier. ([NetSuite](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_51153817515.html))
- **Receipt numbering:** use a sequential number "which uniquely identifies the invoice", with no gaps. Correct a receipt by issuing a credit note that refers to the original, never by deleting it. ([EU VAT Dir. art. 226](https://www.legislation.gov.uk/eudr/2006/112/article/226), [Stripe](https://stripe.com/resources/more/eu-vat-invoice-content-requirements))

**For us:** add a `cash_shift` (opened_by, opening float, closed_by, counted amount, expected amount, variance). Every cash payment and refund must belong to an open shift. Use gapless receipt numbers per series, assigned inside the payment transaction, and void a receipt only with a counter-receipt.

## 10. Offline check-in

- **Verkada:** controllers store events locally during an outage. When the connection returns they first pull the latest config, then upload the stored events. ([Verkada](https://help.verkada.com/en/articles/4428852-verkada-access-offline-operation))
- **Kisi:** caches access rights based on recent use. **Toast:** stores offline card payments and submits them later, the merchant carries the risk of declines, and shift close-out is blocked until those payments are processed. ([Kisi](https://docs.kisi.io/concepts/offline_support/), [Toast](https://doc.toasttab.com/doc/platformguide/platformOfflinePaymentsOverview.html))

**For us:** the reception device keeps a signed allow-list (active members plus passkey public keys) and queues check-ins with a client UUID, the device time and an offline flag. On reconnect it posts them to an endpoint that handles retries safely and accepts the server's decision. Check-ins that conflict are flagged for review, not rejected. Block shift close while the queue still has items.

## Recommendations for space360

| Topic | What we have/planned | Industry pattern | Recommendation | Priority |
|---|---|---|---|---|
| Extend paid booking | Cash pays difference in same step; online refused until a top-up exists | Credit note plus new invoice; pay the difference; paid part untouched (OfficeRnD) | Keep cash. Online: create a pending payment for the difference with a short `pay_by`, and hold only the added time | High |
| Unpaid holds | `pay_by`, lazy expiry, max 1 pending per user | Expiry in minutes (Nexudus); limit of 1 "at any moment" (Skedda) | Keep. Also filter expired holds in every availability query and add a sweep | High |
| Cancellation | No member cancel after start; reversed usage kept | Tiered hours-before-start fees; soft-cancel; admin override | Add tiered cutoffs before start and refund to credit; let admins cancel after start | Medium |
| No-show | (not specified) | 10-15 min grace; log-only mode; paid bookings not auto-removed | 15 min default; paid bookings become `no_show` and are not refunded | Medium |
| Price snapshot | Price stored at creation | Same (Cobot, OfficeRnD) | Also store rate and plan id; price extensions at the current rate | Low |
| Credits | — | No rollover; partial cover plus overage; minutes | Atomic conditional decrement; overage at stored rate | Medium |
| Anti-sharing | Passkey plus NFC/rotating QR | Device binding, anti-passback, photo at desk | Add one open visit per member, a passkey limit, and the photo on screen | High |
| Suspension | Auto-ends at `suspendedUntil` | Auto-resume or manual; can still pay while suspended | Keep. Also allow indefinite suspensions and paying while suspended | Low |
| Cash | Cash at reception | Shift float, counted vs expected, gapless numbers | Add `cash_shift` and gapless receipt series; void by counter-receipt | High |
| Offline check-in | — | Local cache plus event queue, sync on reconnect | Signed allow-list, UUID queue, safe-retry sync, conflicts flagged for review | Medium |
