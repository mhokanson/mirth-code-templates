# Delayed delivery: a destination that uses holdOrRelease

A sending system often sends the same result several times: preliminary, partial, final. Some
receivers want a delay, so that only the latest copy of each order goes out. The
[holdOrRelease](../../templates/holdOrRelease.md) code template makes that decision inside Mirth's
own destination queue. This example shows the rest of one destination around it.

| File | What it is |
|---|---|
| [destination-example.js](destination-example.js) | Part 1: a destination transformer step with this receiver's hold settings. Part 2: the JavaScript Writer script that calls `holdOrRelease` and delivers over MLLP |

## Destination settings

- **Connector type:** JavaScript Writer
- **Queue Messages:** Always
- **Rotate:** on, so a held message moves to the back of the queue and blocks nothing
- **Retry interval:** about a minute; the hold can be no finer than one retry interval

## How it fits together

1. The transformer step works out `holdKey` (one order: the filler order number), `releaseAt`
   (arrival plus the hold) and `releaseNow` (stat results and complete lab orders skip the hold).
2. On every attempt the writer calls `holdOrRelease`:
   - **hold** returns `QUEUED`, and Mirth tries again on the next pass;
   - **send** delivers it; the writer opens the connection itself;
   - **discard** finishes as `SENT` with "NOT DELIVERED" as the response, because a writer can't
     finish a message as filtered.

See [holdOrRelease.md](../../templates/holdOrRelease.md) for the restart behavior and the one
known gap.

## Simplified

The MLLP send in the writer is minimal: no retry and only basic acknowledgement handling. Use your
own sender or code template for real traffic.
