// ================================================================================================
// error-on-message.js - put the error on the message, and fail loud on missing settings
// ================================================================================================
// A destination transformer step. Two rules:
//
//   1. ERRORS GO ON THE MESSAGE. Mirth's server log rotates quickly; a line written at 2 a.m. may
//      be gone by 9. A channelMap value stays with the message, shows in the message browser
//      next to the content, and can be searched and reprocessed.
//
//   2. FAIL LOUD. Required settings are read with a plain lookup that throws when the setting is
//      missing. No silent default: a default that is wrong for one receiver looks like success
//      until that receiver calls.
//
// The error says enough to act on: which setting, which receiver, what was wrong.
// ================================================================================================

// Per-receiver settings, parsed once at deploy (for example in the deploy script) into the
// globalMap as { "{receiver}": { "sendingFacility": "...", "receivingApplication": "..." } }.
var receiver = String($c('receiverKey'));

try {
    var allSettings = $g('receiver_settings');
    if (allSettings == null) {
        throw new Error("receiver_settings is not loaded in the globalMap");
    }
    var settings = allSettings[receiver];
    if (settings == null) {
        throw new Error("receiver_settings has no entry for receiver " + receiver);
    }
    if (!settings.sendingFacility || !settings.receivingApplication) {
        throw new Error("receiver " + receiver + " lacks sendingFacility (MSH-4) or receivingApplication (MSH-5)");
    }

    msg['MSH']['MSH.4']['MSH.4.1'] = String(settings.sendingFacility);
    msg['MSH']['MSH.5']['MSH.5.1'] = String(settings.receivingApplication);
} catch (e) {
    // On the message first, then throw so the message shows as ERROR on the dashboard and alerts.
    channelMap.put('delivery_error', "Not prepared for " + receiver + ": " + e.message);
    throw e;
}
