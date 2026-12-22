# Errors on the message, and an audit entry per delivery

| File | What it is |
|---|---|
| [error-on-message.js](error-on-message.js) | Transformer step: required settings fail loud, and the reason goes on the message |
| [audit-entry.js](audit-entry.js) | Code template: one audit entry per delivery, handed to a separate audit channel; never throws |

## Errors belong on the message

Mirth's server log rotates quickly. A failure at two in the morning may have left the log by the
time someone looks. So every failure is written into the `channelMap` as a named value, which
stays with the message, next to its content, with enough detail to act on.

The companion rule is **fail loud**: a required setting is read with a plain lookup that throws
when it is missing. No fallback default.

## An audit entry for every delivery

| Outcome | Meaning |
|---|---|
| delivered | the receiver acknowledged it (`AA` or `CA`) |
| sent | sent with no acknowledgement to wait for (a file or SFTP drop) |
| not accepted | the receiver answered, but not with an accept |
| failed | anything else, with Mirth's status message |

- Call `logDelivery()` from a one-line step in each destination's **response transformer**.
- A `QUEUED` attempt writes nothing, so a held result logs once, when its hold ends.
- The entry is handed to a separate channel with `router.routeMessage`. That channel queues it
  and posts it to the audit system, so a slow audit system never delays a result.
- Keep the step disabled while a destination points at a test sink.
- It never throws: the delivery already happened. Problems go on the message as `audit_error`.

## Simplified

A real entry usually carries more fields (sender, a record identifier). Add yours, and keep
anything sensitive out of the `channelMap` copy if your message store is not the place for it.
