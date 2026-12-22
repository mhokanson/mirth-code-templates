// ================================================================================================
// wait-writer.js - wait for a related record, using Mirth's queue as the timer
// ================================================================================================
// The script of a JavaScript Writer. The result itself was delivered by another destination when
// it arrived. This destination sends a RELATED record (here, the visit registration for the
// result's visit), which often arrives after the result. Instead of a separate script that runs
// once a day, the destination waits:
//
//   Queue Messages = Always, retry interval = one hour.
//   Each attempt looks the record up (every attempt on the first day; every sixth after that,
//   the others answer QUEUED without a lookup):
//       record found    it is sent; SENT
//       none yet        QUEUED: Mirth runs this script again in an hour
//       time is up      SENT, "not found", and nothing more is tried
//   An attempt that cannot do the lookup or the send is QUEUED the same way, and once time is up
//   it is ERROR, with the reason on the message.
//
// The lookup and the send are placeholders for your own: a REST call to a records service and a
// code template that delivers a file. Both read their settings from the Configuration Map.
// ================================================================================================

var waitHours = 7 * 24;                     // how long the record is waited for, from arrival
var visitNumber = String($c('visitNumber'));
var waitedMillis = new Date().getTime() - connectorMessage.getReceivedDate().getTimeInMillis();
var outOfTime = waitedMillis >= waitHours * 60 * 60 * 1000;

// Lookups spaced by age: every attempt in the first 24 hours, then only every sixth, so a visit
// that never gets a record costs about 48 lookups over 7 days instead of about 168. The last
// attempt, once time is up, always looks. getSendAttempts() counts the attempts before this one:
// Mirth adds this one after the writer returns.
var attemptsBefore = connectorMessage.getSendAttempts();
if (!outOfTime && waitedMillis >= 24 * 60 * 60 * 1000 && attemptsBefore % 6 !== 0) {
    return new Response(Status.QUEUED, "Not looked up on attempt " + (attemptsBefore + 1) +
        ": after the first day the lookup runs every sixth attempt.");
}

// ------------------------------------------------------------------------------------------------
// The lookup. A GET to a records service, which answers {"records": [{"content": "..."}]}.
// ------------------------------------------------------------------------------------------------
var record = null;
var found = 0;
try {
    var baseUrl = $cfg('records_service_url');
    var token = $cfg('records_service_token');
    if (!baseUrl || !token) {
        throw new Error("records_service_url or records_service_token is missing from the Configuration Map");
    }
    var request = new Packages.org.apache.http.client.methods.HttpGet(String(baseUrl) +
        "/visits/" + java.net.URLEncoder.encode(visitNumber, "UTF-8") + "/registrations");
    request.addHeader("Authorization", "Bearer " + String(token));
    // A minute to connect and a minute between packets, so a silent service cannot hold the queue.
    request.setConfig(Packages.org.apache.http.client.config.RequestConfig.custom()
        .setConnectTimeout(60000).setSocketTimeout(60000).build());
    var client = Packages.org.apache.http.impl.client.HttpClients.createDefault();
    var httpStatus;
    var httpBody;
    try {
        var httpResponse = client.execute(request);
        httpStatus = httpResponse.getStatusLine().getStatusCode();
        httpBody = String(Packages.org.apache.http.util.EntityUtils.toString(httpResponse.getEntity(), "UTF-8"));
    } finally {
        client.close();
    }
    if (httpStatus != 200) {
        throw new Error("the records service answered HTTP " + httpStatus);
    }
    var records = JSON.parse(httpBody).records || [];
    found = records.length;
    if (found > 0) {
        record = String(records[0].content);    // one is all the receiver needs
    }
} catch (lookupError) {
    if (outOfTime) {
        return new Response(Status.ERROR, "", "Not sent: the lookup for visit " + visitNumber +
            " did not succeed within " + waitHours + " hours. Last error: " + lookupError);
    }
    return new Response(Status.QUEUED, "Lookup for visit " + visitNumber + " failed, will try again: " + lookupError);
}

if (record === null || record === "") {
    if (outOfTime) {
        return new Response(Status.SENT, "No record for visit " + visitNumber + " in " + waitHours +
            " hours. The result was sent without one.");
    }
    return new Response(Status.QUEUED, "No record yet for visit " + visitNumber + ", will look again.");
}

// ------------------------------------------------------------------------------------------------
// The send. sendFile is a placeholder for your own code template (SFTP, file share, HTTP) that
// throws on failure, so this script decides whether to retry.
// ------------------------------------------------------------------------------------------------
var fileName = "registration_" + connectorMessage.getMessageId() + ".hl7";
try {
    sendFile("receiver_endpoint", "/inbound", fileName, record);
} catch (sendError) {
    if (outOfTime) {
        return new Response(Status.ERROR, "", "Record found for visit " + visitNumber +
            " but not sent within " + waitHours + " hours. Last error: " + sendError);
    }
    return new Response(Status.QUEUED, "Record found for visit " + visitNumber + ", not sent, will try again: " + sendError);
}
return new Response(Status.SENT, "Sent " + fileName + ", the first of " + found + " records for visit " + visitNumber + ".");
