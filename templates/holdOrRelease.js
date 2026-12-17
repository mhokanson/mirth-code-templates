// ================================================================================================
// Results - delayed delivery (hold a result, and let a later copy replace it)
// ================================================================================================
// The Grid's "Delayed Delivery" office setting. Hospital A sends a result more than once as it
// fills in, and an office that sets a delay does not want every copy: it wants the last one.
// So a copy is held for the office's number of minutes, and if a newer copy of the same result
// arrives while it waits, the older one is thrown away and the newer one takes its place.
//
// HOW IT IS DONE IN MIRTH, with nothing outside Mirth:
//
//   The office's destination is a JavaScript Writer with Queue Messages set to Always and
//   "rotate" on. Always, because the writer itself opens the connection to the practice, and
//   that must not happen on the thread the rest of the channel is waiting on. Each time Mirth
//   tries the message, the writer calls holdOrRelease and does what its
//   action says:
//
//       "send"     deliver it now. The writer script does the sending; this function never
//                  touches the network
//       "hold"     return QUEUED; Mirth keeps it in the queue and tries again at the next
//                  retry interval. Rotate puts it at the back, so it blocks nothing.
//       "discard"  a newer copy of this result exists; finish without delivering
//                  (the answer also says whether that newer copy has been sent yet,
//                  newerSent, for an office that merges copies and so keeps the older
//                  ones until then)
//
//   The held messages are in Mirth's own queue, so they survive a restart.
//
//   Three things Mirth does that shape this, each seen on OIE 4.7.0:
//     - One retry interval covers the whole queue: every held message is tried once per
//       pass, then the queue sleeps. It does not sleep between messages.
//     - While anything is held, a new arrival joins the queue and waits for the next pass.
//       So "skips the hold" means out within one retry interval, not out instantly. (Seen
//       with "attempt first"; with Always every message goes through the queue anyway.)
//     - A writer may only finish a message as SENT. FILTERED is turned into ERROR. A
//       discarded copy therefore ends SENT, with "NOT DELIVERED" as its response text.
//
// WHICH COPY IS NEWEST is decided by message id. Ids only go up within a channel, so for one
// result the highest id is the latest copy. An index in the globalChannelMap holds, for each
// result an office is holding, the highest id seen and when that result is due out.
//
// AFTER A RESTART the index is gone, because the globalChannelMap is memory. It rebuilds
// itself: every held message is tried again within one retry interval, and each one writes
// its id into the index if it is the highest so far. Nothing is released for warmUpMillis
// after the index is created, so every held copy has registered before any is judged.
//
// LAST MESSAGE WINS, AND NOTHING IS MERGED. A deliberate choice. The Grid folds the
// copies into one result (its aggregation setting). This does not: what is delivered is always
// one message as Hospital A sent it, the latest for its order. That is why holdKey must identify a
// single order, the filler order number, and never the Grid's aggregation field, which groups
// different tests drawn together. It also means each copy of an order must be complete.
//
// ONE KNOWN GAP, accepted. A copy already delivered is no longer in the
// queue and cannot re-register. If a completed copy is delivered and Mirth restarts before the
// held partial's next retry (one retry interval), the partial will not know it was replaced
// and is delivered when its hold runs out. Outside that window the rebuild is exact.
//
// THE WINDOW IS FIXED FROM THE FIRST COPY. A newer copy inherits the due time of the copy it
// replaces, so a result that keeps updating still leaves on time. Once a result has been
// delivered, a later copy starts a hold of its own. ASSUMED, not shown by any sample.
//
// What an office holds, for how long, and what skips the hold are that office's settings and
// are channel code, at the top of its destination transformer. This file is only the
// mechanism.
// ================================================================================================

// officeCode    the destination's office code, so two offices never share an entry
// holdKey       what makes two messages "the same result": the filler order number
// messageId     this message's id in the channel
// releaseAt     epoch milliseconds when this copy's own hold runs out
// releaseNow    true when the office's settings say this copy skips the hold
function holdOrRelease(officeCode, holdKey, messageId, releaseAt, releaseNow) {

    var warmUpMillis = 3 * 60 * 1000;      // at least two retry intervals of the slowest queue
    var forgetAfterMillis = 60 * 60 * 1000;  // an entry nothing has touched for this long
    var now = java.lang.System.currentTimeMillis();

    var index = globalChannelMap.get('delayedDeliveryIndex');
    if (index == null) {
        index = new java.util.concurrent.ConcurrentHashMap();
        globalChannelMap.put('delayedDeliveryIndex', index);
        globalChannelMap.put('delayedDeliveryReadyAt', now + warmUpMillis);
        globalChannelMap.put('delayedDeliveryPurgedAt', now);
    }

    var entryKey = String(officeCode) + '|' + String(holdKey);
    var stored = index.get(entryKey);
    var entry = stored == null ? null : JSON.parse(String(stored));

    // A newer copy of this result has been seen. This one is not wanted.
    if (entry !== null && entry.id > messageId) {
        return { action: "discard", dueAt: entry.releaseAt, newerSent: entry.sent === true };
    }

    // The first copy's due time carries forward while the result is still being held.
    var dueAt = releaseAt;
    if (entry !== null && !entry.sent && entry.releaseAt < dueAt) {
        dueAt = entry.releaseAt;
    }

    var decision = "hold";
    if (releaseNow) {
        decision = "send";
    } else if (now >= Number(globalChannelMap.get('delayedDeliveryReadyAt')) && now >= dueAt) {
        decision = "send";
    }

    index.put(entryKey, JSON.stringify({
        id: messageId,
        seen: now,
        releaseAt: dueAt,
        sent: decision === "send"
    }));

    // Forget results nothing has touched for an hour. A held copy touches its entry on every
    // retry, so only delivered and abandoned results age out.
    if (now - Number(globalChannelMap.get('delayedDeliveryPurgedAt')) > 10 * 60 * 1000) {
        globalChannelMap.put('delayedDeliveryPurgedAt', now);
        var keys = index.keySet().toArray();
        for (var i = 0; i < keys.length; i++) {
            var old = index.get(keys[i]);
            if (old != null && now - JSON.parse(String(old)).seen > forgetAfterMillis) {
                index.remove(keys[i]);
            }
        }
    }

    return { action: decision, dueAt: dueAt };
}
