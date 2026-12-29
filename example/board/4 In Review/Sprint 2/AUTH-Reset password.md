[//]: # (navigation)

[Boards](../../boards.md) | [Status](../../status.md) | [Sprints](../../sprints.md) | [Epics](../../epics.md) | [Users](../../users.md) | [History](../../history.md)

🔵 [4 In Review](../../_Status/4%20In%20Review.md) / [Sprint 2](../../_Sprints/Sprint%202.md) / [AUTH](../../_Epics/AUTH.md)-Reset password.md

Assignee: 👦🏻 [ME](../../_Users/ME.md) · Created: 2026-12-07 by [👦🏻 ME](../../_Users/ME.md) · Status changed: 2026-12-11 11:05 · [Commits](../../history.md#reset-password)

# Reset password

[//]: # (/navigation)

## Description

Send a link that expires after one hour.

1. The customer enters their e-mail.
2. They open the link and choose a new password.
3. The link stops working once it is used.

## Q&A

### AI: What if the e-mail is unknown?

An error message would tell anyone which addresses have an account.

### ME: Show the same message.

The page always says that a link was sent if the account exists. No e-mail goes out when it does not.

### AI: Do we sign out the other devices?

Someone who knew the old password could still be signed in elsewhere after the change.

### ME:
