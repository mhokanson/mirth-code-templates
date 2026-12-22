// ================================================================================================
// logDelivery - one audit entry for one delivery
// ================================================================================================
// A code template, called by a one-line step in the response transformer of every delivering
// destination:
//
//     logDelivery();
//
// Keep that step DISABLED while the destination still points at a test sink, and enable it in
// the same change that connects the real receiver: no delivery, no audit entry.
//
// It builds the entry and hands it to a separate channel, "Audit Logging", which queues it and
// posts it to the audit system with its own retries. Nothing here calls the audit system, so a
// slow or absent audit system never holds up a delivery.
//
// One entry per attempt that ENDS. A QUEUED attempt writes nothing: a delayed-delivery
// destination answers QUEUED each time it holds a result, so the trail has one line per real
// delivery, not one per retry. The outcome comes from the receiver's response:
//   delivered     an HL7 acknowledgement of AA or CA
//   sent          SENT with no acknowledgement to wait for: a file, SFTP, or an unwaited send
//   not accepted  any other acknowledgement
//   failed        anything else, with Mirth's status message
//
// It never throws: the delivery has already happened. The entry, or why it could not be handed
// on, goes on the message (audit_entry, audit_error).
// ================================================================================================
function logDelivery() {
    var status = String(responseStatus);
    if (status === "QUEUED") { return; }

    try {
        var response = connectorMessage.getResponse();
        var responseContent = response != null && response.getContent() != null ? String(response.getContent()) : "";
        var acknowledgement = /(^|[\r\n])MSA\|([^|^\r\n]*)/.exec(responseContent);
        var ack = acknowledgement ? acknowledgement[2] : null;

        var outcome = "failed";
        if (ack === "AA" || ack === "CA") { outcome = "delivered"; }
        else if (ack !== null) { outcome = "not accepted"; }
        else if (status === "SENT") { outcome = "sent"; }

        var entry = {
            // Names this one delivery of this one message: channel, message, destination.
            "audit_id": String(channelId) + "_" + connectorMessage.getMessageId() + "_" + connectorMessage.getMetaDataId(),
            "outcome": outcome,
            "ack": ack,
            "error": outcome === "failed" && typeof responseStatusMessage !== "undefined" && responseStatusMessage != null
                ? String(responseStatusMessage) : null,
            "destination": String(connectorMessage.getConnectorName()),
            "result_type": String($c("resultType") || "") || null,
            "sent_at": String(new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX").format(new java.util.Date()))
        };
        channelMap.put("audit_entry", JSON.stringify(entry));

        // By name here for readability. router.routeMessageByChannelId(id, ...) survives a rename
        // and travels with an export, so prefer it in production.
        var handedOn = router.routeMessage("Audit Logging", JSON.stringify(entry));
        if (handedOn == null || String(handedOn.getStatus()) === "ERROR") {
            channelMap.put("audit_error", "Not logged: Audit Logging did not take the entry" +
                (handedOn != null && handedOn.getStatusMessage() != null ? " (" + String(handedOn.getStatusMessage()) + ")" : ""));
        }
    } catch (e) {
        channelMap.put("audit_error", "Not logged: " + String(e));
    }
}
