# holdOrRelease

A hospital may send the same result several times as it fills in: preliminary, then partial, then final. Some offices want only the last copy, after a delay. This template implements delayed delivery entirely inside Mirth: a copy waits in the destination's own queue for the office's hold time, and if a newer copy of the same result arrives meanwhile, the older one is discarded. Because the held messages live in Mirth's queue, they survive a restart.

## Signature

```javascript
holdOrRelease(officeCode, holdKey, messageId, releaseAt, releaseNow)
```

| Parameter | Description |
| --- | --- |
| `officeCode` | The destination's office code, so two offices never share an entry. |
| `holdKey` | What makes two messages "the same result": the filler order number. |
| `messageId` | This message's id in the channel (`connectorMessage.getMessageId()`). |
| `releaseAt` | Epoch milliseconds when this copy's own hold runs out. |
| `releaseNow` | `true` when the office's settings say this copy skips the hold. |

Returns `{ action, dueAt }`, plus `newerSent` when the action is `"discard"`:

| Action | What the writer does |
| --- | --- |
| `"send"` | Deliver now. The writer does the sending; this function never touches the network. |
| `"hold"` | Return `QUEUED`. Mirth keeps the message and tries again at the next retry interval. |
| `"discard"` | A newer copy exists. Finish without delivering. `newerSent` says whether that newer copy has gone out yet. |

## Setup

The office's destination is a **JavaScript Writer** with **Queue Messages** set to **Always** and **Rotate** on. Always, because the writer opens the connection itself and must not do it on the thread the rest of the channel is waiting on. Rotate, so a held message goes to the back of the queue and blocks nothing.

## Usage

The office's settings (hold time, what skips the hold) go at the top of the destination transformer as channel code; this template is only the mechanism. In the JavaScript Writer:

```javascript
var holdMinutes = 30;
var fillerOrder = msg['OBR'][0]['OBR.3']['OBR.3.1'].toString();
var received = Number(connectorMessage.getReceivedDate().getTimeInMillis());

var decision = holdOrRelease('CLINICC', fillerOrder, connectorMessage.getMessageId(),
    received + holdMinutes * 60 * 1000, false);

if (decision.action === 'hold') {
    return QUEUED;
}
if (decision.action === 'discard') {
    channelMap.put('delivery', 'NOT DELIVERED: replaced by a newer copy');
    return 'NOT DELIVERED';
}
// decision.action === 'send': open the connection and deliver here
```

For a whole destination around this call (the transformer step that works out the hold settings, and a writer that delivers over MLLP), see [examples/delayed-delivery](../examples/delayed-delivery/README.md).

## Example

Three copies of order `20001` arrive for an office with a 30-minute hold:

| Time | Message id | Status | Result |
| --- | --- | --- | --- |
| 10:00 | 501 | P | held, due 10:30 |
| 10:12 | 517 | P | 501 is discarded at its next retry; 517 inherits the 10:30 due time |
| 10:25 | 538 | F | 517 is discarded; 538 is sent on the first retry after 10:30 |

## Gotchas

- Newest is decided by message id. Ids only increase within a channel, so the highest id for a result is its latest copy.
- The window is fixed from the first copy: a newer copy inherits the due time of the one it replaces, so a result that keeps updating still leaves on time. Once a copy has been delivered, a later copy starts a hold of its own.
- One retry interval covers the whole queue: every held message is tried once per pass, then the queue sleeps. "Skips the hold" therefore means out within one retry interval, not instantly.
- A writer may only finish a message as SENT; FILTERED is turned into ERROR. A discarded copy ends SENT, with "NOT DELIVERED" as its response.
- Last message wins and nothing is merged. `holdKey` must identify a single order (the filler order number), never a field that groups several tests, and each copy must be complete.
- The index lives in the `globalChannelMap`, which is memory. After a restart it rebuilds itself: nothing is released for a warm-up period (3 minutes) so every held copy can register first.
- Known gap: a copy that was already delivered is no longer in the queue and cannot re-register. If a final copy is delivered and Mirth restarts before the held partial's next retry, the partial is delivered when its hold runs out.
- Entries untouched for an hour are purged, checked at most every 10 minutes.
- Behavior was observed on OIE 4.7.0.
