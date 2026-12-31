# Payment webhook review: five most serious problems, worst first

**1. SQL injection through `paymentId`.** It is pasted into the SQL string, and the endpoint accepts
requests from anyone. A crafted value can run extra statements.
*Impact:* an attacker could read member data, change plan dates, or delete the members and
payments tables. Members' data leaks; WTF Gyms can lose its records.
*Fix:* parameterised queries only.

**2. No signature verification.** The gateway signs each request, but the handler never checks.
*Impact:* anyone who knows the URL and a member id can post a fake `payment.captured` and get a
membership for free. WTF Gyms loses revenue and cannot trust its payment table.
*Fix:* HMAC over the raw body, compared in constant time, before reading anything else.

**3. Paise compared with rupees.** `amount` (paise) is compared with `price_per_month * months`
(rupees), so the bar is 100 times too low.
*Impact:* paying ₹15 passes the check for a ₹1,500 plan. Underpayments are granted in full.
*Fix:* compare in paise (`price_per_month * 100 * months`), using integers.

**4. Duplicate and partial processing.** "Check, then update, then insert" is not atomic and
`payment_id` is not unique.
*Impact:* two simultaneous deliveries both pass the check and both write (plans extended twice). A
crash between the update and the insert leaves an extension with no payment record, and the
retry extends again. Two different payments for one member can also overwrite each other.
*Fix:* one transaction, a member row lock, and `UNIQUE (payment_id)` with `ON CONFLICT DO NOTHING`.

**5. Extension starts from today.** `newEnd = now + months` ignores the days already paid for.
*Impact:* a member renewing 20 days early loses those 20 days. This is the reported missing days.
`setMonth` also overflows (31 January + 1 month lands in March).
*Fix:* extend from the later of current expiry and today, using database date arithmetic.

## Also worth fixing
- `months` and `amount` are not validated (negative, huge or string values are accepted).
- Express 4 does not catch errors from async handlers, so a failure or unknown member leaves the
  request hanging with no useful log.
- An underpayment is recorded like a successful one, so nobody is prompted to follow up.

## Deployment
Apply `001_payments_unique.sql` first (it sets aside existing duplicates for investigation), set
`PAYMENT_WEBHOOK_SECRET`, then deploy `payment-webhook-fixed.js`. Plans already damaged by bugs
3 to 5 need a separate reconciliation against the gateway's records.
