[//]: # (navigation)

[Boards](../../boards.md) | [Status](../../status.md) | [Sprints](../../sprints.md) | [Epics](../../epics.md) | [Users](../../users.md) | [History](../../history.md)

🔵 [4 In Review](../../_Status/4%20In%20Review.md) / [Sprint 2](../../_Sprints/Sprint%202.md) / [AUTH](../../_Epics/AUTH.md)-Reset password.md

Assignee: 👦🏻 [ME](../../_Users/ME.md) · Created: 2026-12-07 by [👦🏻 ME](../../_Users/ME.md) · Status changed: 2026-12-11 11:05 · [Commits](../../history.md#reset-password)

# Reset password

[//]: # (/navigation)

## Description

Let a customer who lost their password choose a new one, with a link that expires after one hour.

1. The customer enters their e-mail.
2. They open the link and choose a new password.
3. The link stops working once it is used.

## Q&A

### AI, 2026-12-08: What if the e-mail is unknown?

An error message would tell anyone which addresses have an account.

### ME, 2026-12-08: Show the same message.

The page always says that a link was sent if the account exists. No e-mail goes out when it does not.

### AI, 2026-12-08: Do we also ask for a code sent to the phone?

It is safer, but it is another goal than getting back in. I advise an item of its own.

### ME, 2026-12-08: Yes, in its own item.

It is now [Two-factor sign-in](../../1%20Backlog/AUTH-Two-factor%20sign-in.md), in the backlog.

### AI, 2026-12-11: Do we sign out the other devices?

Someone who knew the old password could still be signed in elsewhere after the change. I advise yes.

### ME:
