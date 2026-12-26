[//]: # (navigation)

[Boards](../../boards.md) | [Epics](../../epics.md) | [Sprints](../../sprints.md) | [Status](../../status.md) | [Users](../../users.md) | [History](../../history.md)

**Item** · File: SHOP-Card payment.md · Epic: 🟢 [SHOP](../../_Epics/SHOP.md) · Sprint: [Sprint 2](../../_Sprints/Sprint%202.md) · Status: [In Progress](../../_Status/3%20In%20Progress.md) · Assignee: [JD](../../_Users/JD.md) · Created: 2026-12-07 by [JD](../../_Users/JD.md)

# Card payment

[//]: # (/navigation)

## Description

Accept credit and debit cards.

## Q&A

### @LK Do we store card numbers?

Customers will ask, and I would like to give them a clear answer on the help page.

### @JD No, never.

The payment provider keeps them. We only receive a reference to the payment and the last four digits.

### @SR What happens when a card is refused?

The customer should not have to fill the cart again.

### @JD The cart is kept.

The customer stays on the payment page, with a message that depends on the reason.

| Reason | Message |
| --- | --- |
| Card expired | Check the date or use another card. |
| Payment refused | Contact your bank or use another card. |
| Provider unavailable | Try again in a few minutes. |
