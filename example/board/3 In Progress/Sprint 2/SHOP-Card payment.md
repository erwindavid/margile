[//]: # (navigation)

[Boards](../../boards.md) | [Status](../../status.md) | [Sprints](../../sprints.md) | [Epics](../../epics.md) | [Users](../../users.md) | [History](../../history.md)

🟢 [3 In Progress](../../_Status/3%20In%20Progress.md) / [Sprint 2](../../_Sprints/Sprint%202.md) / [SHOP](../../_Epics/SHOP.md)-Card payment.md

Assignee: 🤖 [AI](../../_Users/AI.md) · Created: 2026-12-07 by [👦🏻 ME](../../_Users/ME.md) · Status changed: 2026-12-10 09:15 · [Commits](../../history.md#card-payment)

# Card payment

[//]: # (/navigation)

## Description

Accept credit and debit cards. The answers for customers are in the
[payment help page](../../5%20Done/Sprint%202/DOC-Payment%20help%20page.md).

- [x] Show the form of the payment provider
- [x] Mark the order as paid
- [ ] Explain why a card is refused

## Q&A

### AI, 2026-12-10: Do we store card numbers?

It would make the next order faster, but we would have to protect them.

### ME, 2026-12-10: No, never.

The payment provider keeps them. We only receive a reference to the payment and the last four digits.

### AI, 2026-12-11: What happens when a card is refused?

The customer should not have to fill the cart again.

### ME, 2026-12-11: The cart is kept.

The customer stays on the payment page, with a message that depends on the reason.

| Reason | Message |
| --- | --- |
| Card expired | Check the date or use another card. |
| Payment refused | Contact your bank or use another card. |
| Provider unavailable | Try again in a few minutes. |
