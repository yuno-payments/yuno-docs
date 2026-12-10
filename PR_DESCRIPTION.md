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
- Local price and taxes, hosted payment link: the example body now carries `vault_on_success: true`, with a bullet that says why
- Local price and taxes, own page: the sentence "charge the local amount before the quote expires" is replaced by the payment `amount` that binds the FX quote (`source: YUNO_FX_QUOTE`, `fx_quote_id`)
- Replace the hosted invoice page: the "Needs proof" warning is gone, and the saved card sentence now carries the condition of the top-ups page

## Needs confirmation before merge

1. Webhook event list and signing secret: the "Reviewer note, remove before merge" warning sits on the section. Needs confirmation from the Stripe integration owner. The list comes from `gh search code --repo yuno-payments/stripe-webhook` (no clone): `payment_intent.succeeded`, `payment_failed`, `processing`, `canceled`, `charge.succeeded`, `charge.failed`, `setup_intent.succeeded`, `setup_failed`, `charge.dispute.created`, `funds_withdrawn`, `funds_reinstated`, `refund.created`, `refund.updated`, `refund.failed`, `charge.refund.updated`. Not checked: other event types the handler may accept, whether the endpoint verifies `Stripe-Signature` (an open security follow-up exists in that repo), and what the merchant does with a signing secret. The page says nothing about the secret
2. "Your Yuno Stripe connection" wording: the section assumes the endpoint matters when Stripe processes payments through a Yuno connection. Not confirmed for every setup
3. Troubleshooting row: the Stripe PaymentIntent and delivery log check is reasoning from our 3DS evidence (0 Stripe events for 5 payments, controls positive), not a verified root cause for any merchant
4. Local price through the API: `amount.source: YUNO_FX_QUOTE` and `amount.fx_quote_id` are not in the Create payment reference (the OpenAPI file has `fx_quote` only under `/fx-rates/quote` and `/payment-links`). The names come from the API's own 400 ("The field 'amount.fx_quote_id' is required when amount.source is YUNO_FX_QUOTE and is not allowed otherwise") and from the request model of the payment API. Runs on our test account on 10 December 2026: 2 payments with both fields created the subscription (GBP 17.55 charged, first invoice paid for 22.80 USD), 3 payments in GBP without them succeeded and created nothing. The owner confirms the contract and adds the fields to the reference
5. Refund row in the flows page uses the path from the reference page (`/payments/{id}/transactions/{transaction_id}/refund`), not rerun
6. `vault_on_success` on pay first: with the published link example (no `vault_on_success`) the customer was charged and no subscription was created, 2 of 2 runs, with no error and no creation failure event seen. With the field, 2 of 2 runs created the subscription. Same on the API path: 1 run without the field created nothing, 3 runs with it created the subscription. Product question for the owner: should a link or a payment with `external_subscription.items` and no stored card be refused and not charged
7. Business block: the guide and the Lite Web page say the form shows an optional business block. On our test account neither the SDK form (v1.11.66) nor the hosted payment page renders it (hosted page inputs: cardholder name, email, country). The business treatment itself works through the tax quote with `tax_information` (reverse charge, tax ID saved on the Stripe customer). Text not changed, the owner says what turns the block on
8. "Testing in sandbox" says postal code `10001` gets 8.875%: our test account answered `NO_TAX` for it, which fits an account with no New York registration. Text not changed

9. Card first trial with the SDK enrollment form: a new "Reviewer note, remove before merge" warning sits on the section. On our test account on 10 December 2026 the link call refused a card enrolled with the SDK enrollment form (`400 VAULTED_TOKEN_WITHOUT_NETWORK_TRANSACTION_ID`, 3 of 3 calls on 2 cards, both $0 verifications approved), while the same card number enrolled through the Enroll payment method endpoint linked 3 of 3. A $0 verify payment with `external_subscription` linked the SDK cards (3 of 3, one run through trial end with tax). The session enrollment object answers 400 for `verify.external_subscription` ("not supported on the session enrollment flow yet"). Question for the owner: which trial route does the page document for merchants without card data on their backend, and is the 400 on the link call intended
10. Tax line types: `reference/taxes/create-tax-quote.mdx` and the local price page tell the reader to send each quote line in `additional_data.order.taxes`. A quote for a Japanese address returned a line of type `JCT`, and Create payment refused it (`400 INVALID_PARAMETERS` on `additional_data.order.taxes[0].type`). Its reference lists VAT, AIRPORT_TAX, CONSUMPTION_TAX, VAT_LAW_17934, VAT_LAW_19210, VAT_EXEMPTION and ISV. The same payment with the type sent as `CONSUMPTION_TAX` passed and created the subscription. Text not changed, the owner says whether the payment should accept the quote's types or the page should give a mapping
11. Tax quote for India with only the country in the address answered `422 TAX_LOCATION_INVALID`. Text not changed, a line on which countries need a postal code would help

## Needs proof (marked on the page)

- Card first: proven on our test account on 10 December 2026, so the warning is gone. Order of the calls in the run log: card enrolled with a 0.00 verification (no subscription on it), trialing subscription created in Stripe one second later, link call answered `LINKED`, no payment before trial end, then the first invoice was charged at trial end, paid in Stripe with one payment record, and reported
- Replace the hosted invoice page: proven on our test account on 10 December 2026, so the warning is gone. A link for an open invoice was paid in a browser (invoice paid in Stripe with one payment record, report sent), and so was a link for the open first invoice of an incomplete subscription (subscription moved to active). Not proven: the card saved as the subscription default, which the top-ups page limits to a subscription whose payments Yuno already handles. On a subscription created in Stripe and never paid through Yuno the link paid the invoice and saved no card, which matches that condition

## How each sample was proven

| Sample | Source |
| --- | --- |
| Enroll with `verify` and no `external_subscription` | `log.jsonl`, label "enroll card verify", 201 `ENROLLED`, card number and CVV redacted there and replaced by `"..."` on the page |
| Link body (`account_id`, `customer_payer.id`, `vaulted_token`, `external_customer_id`) | `log.jsonl`, label "link payment method", POST `/external-subscriptions/{sub}/payment-method`, 200 `LINKED`. IDs replaced by placeholders |
| `TAX_QUOTE_NOT_APPLICABLE` and its message | `log.jsonl`, "204 matrix: checkout_session(plain) + address", 400, 13:27:05Z. Your brief gives 12:04 UTC for the first verification, which is not in this log |
| Public key only quote, `checkout_session` and `address` | `log.jsonl`, "204 matrix: checkout_session(tax_true) + address", 200. The same body with the secret key returns 400 (`checkout_session` not allowed with the secret key), which matches the reference page |
| Webhook URLs | Your brief, plus the merchant sandbox URL found in a prior investigation. Not called |
| Payment link sample with `external_invoice` | Run on our test account, 10 December 2026: link created with 201, paid in a browser, payment SUCCEEDED, invoice paid with one payment record |
| Link example with `vault_on_success`, `tax_collection`, `local_pricing` | Runs on our test account, 10 December 2026: UK buyer, 22.80 USD and GBP 17.55, both created an active subscription with the first invoice paid for 2280 and 380 tax |
| Payment `amount` with `source` and `fx_quote_id` | Run on our test account, 10 December 2026: 201 SUCCEEDED, GBP 17.55, subscription active, activation report sent. The FX quote id on the page is from that run (it is expired) |
| Retries table, flows table | Existing published pages and the parity research, section E. No new calls |

## Checks run

- `mint broken-links`: success, no broken links (the four OpenAPI warnings on banking-connectivity files are pre-existing)
- `node scripts/check-descriptions.cjs`: no message for the changed pages (existing failures are in translated changelog files)
- `docs.json` parses
- `mint dev` was not started
