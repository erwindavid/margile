[//]: # (navigation)

[Boards](../../boards.md) | [Status](../../status.md) | [Sprints](../../sprints.md) | [Epics](../../epics.md) | [Users](../../users.md) | [History](../../history.md)

🔵 [5 Done](../../_Status/5%20Done.md) / [Sprint 1](../../_Sprints/Sprint%201.md) / [AUTH](../../_Epics/AUTH.md)-Login page.md

Assignee: 🤖 [AI](../../_Users/AI.md) · Created: 2026-11-23 by [👦🏻 ME](../../_Users/ME.md) · Status changed: 2026-11-27 10:45 · [Commits](../../history.md#login-page)

# Login page

[//]: # (/navigation)

## Description

Sign in with an e-mail and a password. Someone who guesses passwords must be stopped, without getting in the way of customers.

Done when a program can try no more than 300 passwords an hour on an account, and a customer never has a puzzle to solve.

## Q&A

### AI, 2026-11-25: How do we stop someone who guesses passwords?

I advise a captcha after three wrong passwords: it is quick to add.

### ME, 2026-11-25: Try it.

### AI, 2026-11-26: The captcha is hard to read on a phone. Shall I replace it with a wait?

I advise one minute after five wrong passwords: nothing to read, and guessing becomes too slow to be worth it.

### ME, 2026-11-26: Yes, one minute.

Say how long is left, so that nobody thinks the page is broken.

## Result

Customers sign in with an e-mail and a password, and the goal is reached: 300 tries an hour at most, and no puzzle.

- After five wrong passwords, the page says how long to wait.
- The right password also waits, or the wait would tell which one is right.

## Notes

| Attempt | Tries an hour | On a phone | Kept |
| --- | --- | --- | --- |
| Captcha after three wrong passwords | about 200 | 4 people out of 10 failed it | no |
| Lock the account until an e-mail is opened | 5 | fine, but anyone can lock out a customer | no |
| Wait one minute after five wrong passwords | 300 | fine | yes |

The wait is counted per account, not per address: a whole office can share one address.
