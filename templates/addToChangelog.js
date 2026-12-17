/**
	Records what a script changed in a message, as diff lines, in the channel map
	key "msg_changelog" (a JSON array, one entry per call).

	@param {Object} payload
		caller  - where the change happened, e.g. "source::2::Convert MDM to ORU"
		          (connector::transformer step::step name). Mirth exposes no step
		          number or name to scripts, so the caller says it. The channel ID
		          is added here, so leave it out.
		changes - array of diff lines: "-" for what was there, "+" for what
		          replaced it, then the location, a space, and the value. A
		          location alone means the whole segment or field was removed or
		          added ("-ZPD", "+OBR").

	Example:
		addToChangelog({
			caller:  'source::2::Convert MDM to ORU',
			changes: ['-MSH-9 MDM^T02', '+MSH-9 ORU^R01', '-ZPD', '-TXA', '+OBR']
		});

	Values longer than 100 characters are cut to their first 40 plus their length,
	so an embedded document can never balloon the changelog.

	Throws on a malformed payload: a bad call is a bug in the caller, and should
	be found the first time it runs.
*/
function addToChangelog(payload) {
	if (!payload || !payload.caller || !(payload.changes instanceof Array) || payload.changes.length === 0) {
		throw new java.lang.Exception('addToChangelog :: expected { caller: "...", changes: ["-LOC value", "+LOC value"] }');
	}

	var changes = [];
	for (var i = 0; i < payload.changes.length; i++) {
		var line = String(payload.changes[i]);
		if (!/^[+-]\S/.test(line)) {
			throw new java.lang.Exception('addToChangelog :: change ' + (i + 1) + ' must start with + or - and a location: "' + line.substring(0, 60) + '"');
		}
		var space = line.indexOf(' ');
		if (space !== -1 && line.length - space - 1 > 100) {
			line = line.substring(0, space + 41) + '... (' + (line.length - space - 1) + ' chars)';
		}
		changes.push(line);
	}

	var changelog = $c('msg_changelog') ? JSON.parse(String($c('msg_changelog'))) : [];
	changelog.push({
		"n": changelog.length + 1,
		"caller": String(channelId) + '::' + String(payload.caller),
		"message_id": connectorMessage.getMessageId(),
		"changes": changes
	});
	channelMap.put('msg_changelog', JSON.stringify(changelog));
}
