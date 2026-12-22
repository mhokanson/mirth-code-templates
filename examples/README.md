# Examples

The [templates](../templates) are reusable functions. These examples are different: each shows a
pattern built from a destination's settings and its scripts, the way it would sit in a channel.
They go with the article [Same Output, New Engine - Part 2](https://hokanson.dev/same-output-new-engine-part-2).

**These are simplified illustrations, not drop-in production code.** Names, endpoints and settings
are placeholders. Read them for the pattern, then adapt and test them in your own environment.

| Example | What it shows |
|---|---|
| [delayed-delivery](delayed-delivery/README.md) | A destination that holds each result so a newer copy of the same order can replace it, using [holdOrRelease](../templates/holdOrRelease.md) |
| [wait-for-it](wait-for-it/README.md) | Mirth's queue as a timer: retry until a related record exists, then send it, and give up after seven days |
| [errors-and-audit](errors-and-audit/README.md) | Required settings that fail loud, errors written onto the message, and one audit entry per delivery |
