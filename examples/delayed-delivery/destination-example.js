// ================================================================================================
// destination-example.js - how a destination uses holdOrRelease
// ================================================================================================
// Two scripts from ONE destination, shown together:
//   PART 1  a step in the destination's transformer: this destination's own hold settings
//   PART 2  the script of the destination's JavaScript Writer
//
// Destination settings: JavaScript Writer, Queue Messages = Always, Rotate = on, and a retry
// interval of a minute or so (the hold can be no finer than one retry interval).
// ================================================================================================


// ------------------------------------------------------------------------------------------------
// PART 1 - destination transformer step: what this receiver holds, for how long, what skips it
// ------------------------------------------------------------------------------------------------

// Minutes a result waits, so that a later copy of the same order can replace it.
// A result type not listed is not held.
var holdMinutes = { "Laboratory": 120, "Microbiology": 120 };

// Results that skip the wait: priority in OBR-27.6 (stat, as soon as possible, timing critical),
// and, for laboratory results only, an order already complete in ORC-25.1.
var releasePriorities = ["S", "A", "T"];
var releaseOrderStatuses = { "Laboratory": ["CM"] };

var resultType = String($c('resultType'));
var minutes = holdMinutes.hasOwnProperty(resultType) ? holdMinutes[resultType] : 0;
var firstOrder = msg['OBR'].length() > 0 ? msg['OBR'][0] : null;

var releaseNow = minutes === 0 || firstOrder === null;
if (!releaseNow && releasePriorities.indexOf(firstOrder['OBR.27']['OBR.27.6'].toString()) !== -1) {
    releaseNow = true;
}
if (!releaseNow && msg['ORC'].length() > 0 && releaseOrderStatuses.hasOwnProperty(resultType) &&
        releaseOrderStatuses[resultType].indexOf(msg['ORC'][0]['ORC.25']['ORC.25.1'].toString()) !== -1) {
    releaseNow = true;
}

// Two messages are the same order when they carry the same filler order number (OBR-3.1). A
// message with no filler number is keyed on its own control ID, so nothing ever replaces it.
var holdKey = firstOrder === null ? '' : firstOrder['OBR.3']['OBR.3.1'].toString();
if (holdKey === '') { holdKey = 'MSH-10:' + msg['MSH']['MSH.10']['MSH.10.1'].toString(); }

// The window counts from when the message arrived, not from this attempt.
var heldFrom = connectorMessage.getReceivedDate().getTimeInMillis();
connectorMap.put('holdKey', holdKey);
connectorMap.put('releaseAt', String(heldFrom + minutes * 60 * 1000));
connectorMap.put('releaseNow', String(releaseNow));


// ------------------------------------------------------------------------------------------------
// PART 2 - the JavaScript Writer script
// ------------------------------------------------------------------------------------------------
// What this script answers is what the dashboard shows for the message:
//     SENT     delivered, or discarded (the response text says "NOT DELIVERED")
//     QUEUED   held; Mirth runs this script again at the next retry interval
//     ERROR    the send failed after release, with the reason on the message

var held = holdOrRelease(
    "example_receiver",
    String(connectorMap.get('holdKey')),
    Number(connectorMessage.getMessageId()),
    Number(connectorMap.get('releaseAt')),
    String(connectorMap.get('releaseNow')) === 'true');

// A writer cannot finish a message as FILTERED, so a replaced copy ends SENT and says so.
if (held.action === "discard") {
    return new Response(Status.SENT, "NOT DELIVERED. Replaced by a newer copy of " + connectorMap.get('holdKey'));
}
if (held.action === "hold") {
    return new Response(Status.QUEUED, "Held for " + connectorMap.get('holdKey') + " until " +
        new java.util.Date(held.dueAt));
}

// Released: the writer opens the connection itself. Here, a plain MLLP send over TCP. The
// connection is a Configuration Map entry holding {"host": "...", "port": 0}. It is required:
// no default, so a missing setting fails loud instead of sending somewhere wrong.
var socket = null;
try {
    var endpoint = JSON.parse(String($cfg('example_receiver_endpoint') || ''));
    if (!endpoint.host || !endpoint.port) {
        throw new Error("Configuration Map entry example_receiver_endpoint has no host or port");
    }
    socket = new java.net.Socket();
    socket.connect(new java.net.InetSocketAddress(String(endpoint.host), Number(endpoint.port)), 30000);
    socket.setSoTimeout(30000);
    var out = socket.getOutputStream();
    out.write(new java.lang.String('\u000b' + connectorMessage.getEncodedData() + '\u001c\r').getBytes('UTF-8'));
    out.flush();

    // Read the acknowledgement up to the MLLP end block.
    var input = socket.getInputStream();
    var ack = new java.io.ByteArrayOutputStream();
    var b;
    while ((b = input.read()) !== -1 && b !== 0x1c) {
        if (b !== 0x0b) { ack.write(b); }
    }
    return new Response(Status.SENT, String(new java.lang.String(ack.toByteArray(), 'UTF-8')),
        "Released " + connectorMap.get('holdKey'));
} catch (sendError) {
    // The error goes on the message, where it will still be when someone looks.
    channelMap.put('delivery_error', "Not delivered to example_receiver: " + sendError);
    return new Response(Status.ERROR, "", "Not delivered: " + sendError);
} finally {
    if (socket != null) { try { socket.close(); } catch (ignored) { } }
}
