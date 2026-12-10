# Stripe Billing: payment webhook endpoint, flows overview, card-first trials, retries, invoice link, tax quote

Local branch `docs/stripe-billing-flows-webhook-trials`, based on `origin/main` (0ba60a94, 9 Dec 2026). Not pushed. `origin/master` is a stale 2025 branch and was not used.
Only English pages changed. The i18n sync bot owns the translated copies and the `es`, `pt-br`, `fr`, `zh-hans` and `tr` navigation entries.

## Summary

- Stripe Billing guide: new section "Add the payment webhook endpoint in Stripe" (sandbox and production URLs, why, events), a checklist step, a Disputes sentence and a Troubleshooting row "A 3DS payment stays PENDING after the challenge"
- New page "Stripe Billing: every flow at a glance" (`stripe-billing-flows`), added to the Subscriptions group in `docs.json`
- Free trials: new subsection "Card first, subscription after"
- Failed payments and retries: new subsection "Is there an equivalent of Stripe Smart Retries?"
- New section "Replace the hosted invoice page" (payment link with `external_invoice`)
- Tax quote guide and reference: browser side sends the public key only, new Errors table with `400 TAX_QUOTE_NOT_APPLICABLE`. No 204 is documented
- Stripe Link is not documented as an available method. It appears only as an example of what stays on Stripe

## Needs confirmation before merge

1. Webhook event list and signing secret: the "Reviewer note, remove before merge" warning sits on the section. Needs confirmation from the Stripe integration owner. The list comes from `gh search code --repo yuno-payments/stripe-webhook` (no clone): `payment_intent.succeeded`, `payment_failed`, `processing`, `canceled`, `charge.succeeded`, `charge.failed`, `setup_intent.succeeded`, `setup_failed`, `charge.dispute.created`, `funds_withdrawn`, `funds_reinstated`, `refund.created`, `refund.updated`, `refund.failed`, `charge.refund.updated`. Not checked: other event types the handler may accept, whether the endpoint verifies `Stripe-Signature` (an open security follow-up exists in that repo), and what the merchant does with a signing secret. The page says nothing about the secret
2. "Your Yuno Stripe connection" wording: the section assumes the endpoint matters when Stripe processes payments through a Yuno connection. Not confirmed for every setup
3. Troubleshooting row: the Stripe PaymentIntent and delivery log check is reasoning from our 3DS evidence (0 Stripe events for 5 payments, controls positive), not a verified root cause for any merchant
4. Local price display row in the flows page: the 4 Dec behaviour (charge currency) is unresolved internally, so the row only links the FX quote reference
5. Refund row in the flows page uses the path from the reference page (`/payments/{id}/transactions/{transaction_id}/refund`), not rerun

## Needs proof (marked on the page)

- Card first: the page keeps a "Needs proof" warning because `RESULTS.md` did not exist when I finished (the other worker had not written it). `results.json` in the same folder shows F5_link pass, and F5_trial_end `[false, true]` (first run failed, second passed), but I did not read the trial-end evidence. The enroll and link bodies on the page are from `log.jsonl` (13:26:43 to 13:26:55Z, link 200 `LINKED`). Check `RESULTS.md` for F5 PASS, then delete the warning
- Replace the hosted invoice page: request body is the documented shape, not run. Warning on the page. No run on our test account of a payment link with `external_invoice` exists

## How each sample was proven

| Sample | Source |
| --- | --- |
| Enroll with `verify` and no `external_subscription` | `log.jsonl`, label "enroll card verify", 201 `ENROLLED`, card number and CVV redacted there and replaced by `"..."` on the page |
| Link body (`account_id`, `customer_payer.id`, `vaulted_token`, `external_customer_id`) | `log.jsonl`, label "link payment method", POST `/external-subscriptions/{sub}/payment-method`, 200 `LINKED`. IDs replaced by placeholders |
| `TAX_QUOTE_NOT_APPLICABLE` and its message | `log.jsonl`, "204 matrix: checkout_session(plain) + address", 400, 13:27:05Z. Your brief gives 12:04 UTC for the first verification, which is not in this log |
| Public key only quote, `checkout_session` and `address` | `log.jsonl`, "204 matrix: checkout_session(tax_true) + address", 200. The same body with the secret key returns 400 (`checkout_session` not allowed with the secret key), which matches the reference page |
| Webhook URLs | Your brief, plus the merchant sandbox URL found in a prior investigation. Not called |
| Payment link sample, retries table, flows table | Existing published pages and the parity research, section E. No new calls |

## Checks run

- `mint broken-links`: success, no broken links (the four OpenAPI warnings on banking-connectivity files are pre-existing)
- `node scripts/check-descriptions.cjs`: no message for the changed pages (existing failures are in translated changelog files)
- `docs.json` parses
- `mint dev` was not started
