/**
	Converts an HL7 v2.3 ORU^R01 message with textual results to an MDM^T02 message.
	Removes ORC and OBR segments, builds a TXA segment from OBR field mappings, and
	preserves PID, PV1, and text-type OBX segments. Logs all changes to the message
	changelog via addToChangelog().

	@param {object} msg - The E4X XML message object provided by Mirth
	@return {object} The converted HL7 message as an E4X XML object
*/
function ORUtoMDM(msg) {

	// === HELPERS ===

	var serializer = SerializerFactory.getSerializer('HL7V2');

	function segToString(segNode) {
		var segXML = '<HL7Message>' + segNode.toXMLString() + '</HL7Message>';
		var hl7 = String(serializer.fromXML(segXML));
		return hl7.split(String.fromCharCode(13))[0];
	}

	function nowHL7() {
		var d = new Date();
		function pad(n) { return n < 10 ? '0' + n : '' + n; }
		return d.getFullYear().toString()
			+ pad(d.getMonth() + 1)
			+ pad(d.getDate())
			+ pad(d.getHours())
			+ pad(d.getMinutes())
			+ pad(d.getSeconds());
	}

	// ============================================================
	// MSH - swap MSH-9 to MDM^T02
	// ============================================================
	var mshString = segToString(msg['MSH']);
	var mshParts  = mshString.split('|');
	var changes   = ['-MSH-9 ' + mshParts[8], '+MSH-9 MDM^T02'];
	mshParts[8]   = 'MDM^T02';
	var MSH       = mshParts.join('|');

	// ============================================================
	// PID - use as-is
	// ============================================================
	var PID = segToString(msg['PID']);

	// ============================================================
	// PV1 - use source if present, otherwise stub
	// ============================================================
	var pv1String = segToString(msg['PV1']);
	var PV1       = (pv1String && pv1String.length > 4) ? pv1String : 'PV1|1|O';

	// ============================================================
	// OBR/ORC - discarded; OBR fields are mapped to TXA below
	// ============================================================
	var obrString = segToString(msg['OBR']);
	changes.push('-ORC', '-OBR');

	// ============================================================
	// OBR fields - read directly from E4X for TXA mapping
	// ============================================================
	var obrObsDateTime    = msg['OBR']['OBR.7']['OBR.7.1'].toString();    // -> TXA.4 activity datetime
	var obrRptDateTime    = msg['OBR']['OBR.22']['OBR.22.1'].toString();  // -> TXA.7 transcription datetime
	var obrResultStatus   = msg['OBR']['OBR.25']['OBR.25.1'].toString();  // -> TXA.17 document status
	var obrOrderingProv   = obrString.split('|')[16];                     // -> TXA.5 primary activity provider (keep full composite)
	var obrFillerOrderNum = msg['OBR']['OBR.3']['OBR.3.1'].toString();    // -> TXA.12/15 document number

	var txaDocType    = obrString.split('|')[4] || 'NOTE';

	// ============================================================
	// MSH fields - read directly from E4X
	// Note: MSH field numbers are offset by 1 in E4X due to MSH.1
	// being the field separator character itself.
	// ============================================================
	var msgControlId = msg['MSH']['MSH.10']['MSH.10.1'].toString();        // MSH.10 message control ID

	// ============================================================
	// TXA.17 - map ORU result status to MDM document status
	// ============================================================
	var statusMap = { 'P':'DO', 'F':'AU', 'C':'AU', 'X':'OB', 'I':'DI', 'R':'DO' };
	var txaDocStatus  = statusMap[obrResultStatus] || 'AU';
	var txaDocNumber  = obrFillerOrderNum || msgControlId || nowHL7();
	var txaActivityDT = obrObsDateTime || nowHL7();

	// ============================================================
	// TXA - build pipe-delimited segment
	// ============================================================
	var TXA = [
		'TXA',
		'1',              // TXA.1  Set ID
		txaDocType,       // TXA.2  Document Type
		'TX',             // TXA.3  Document Content Presentation
		txaActivityDT,    // TXA.4  Activity Date/Time
		obrOrderingProv,  // TXA.5  Primary Activity Provider
		txaActivityDT,    // TXA.6  Origination Date/Time
		obrRptDateTime,   // TXA.7  Transcription Date/Time
		'',               // TXA.8  Edit Date/Time
		'',               // TXA.9  Originator Code/Name
		'',               // TXA.10 Assigned Document Authenticator
		'',               // TXA.11 Transcriptionist Code/Name
		txaDocNumber,     // TXA.12 Unique Document Number
		'',               // TXA.13 Parent Document Number
		'',               // TXA.14 Placer Order Number
		obrFillerOrderNum,// TXA.15 Filler Order Number
		'',               // TXA.16 Unique Document File Name
		txaDocStatus,     // TXA.17 Document Completion Status
		'',               // TXA.18 Document Confidentiality Status
		'AV',             // TXA.19 Document Availability Status
		'',               // TXA.20 Document Storage Status
	].join('|');

	changes.push('+TXA');

	// ============================================================
	// OBX - serialize each segment, filter to text value types,
	// re-sequence Set IDs
	// ============================================================
	var obxSegments = [];
	var obxList     = msg['OBX'];
	var obxSetId    = 1;

	for (var i = 0; i < obxList.length(); i++) {
		var obxString = segToString(obxList[i]);
		var obxType   = obxList[i]['OBX.2']['OBX.2.1'].toString().toUpperCase();

		if (obxType === 'TX' || obxType === 'FT' || obxType === 'ST' || obxType === '') {
			var obxParts  = obxString.split('|');
			obxParts[1]   = obxSetId.toString();
			obxSegments.push(obxParts.join('|'));
			obxSetId++;
		}
	}

	if (obxSegments.length === 0) {
		obxSegments.push('OBX|1|TX|||No report text available|||||||F');
	}

	// ============================================================
	// Assemble and return as E4X XML object
	// ============================================================
	var segmentSeparator = String.fromCharCode(13);
	var segments         = [MSH, PID, PV1, TXA].concat(obxSegments);
	var hl7String        = segments.join(segmentSeparator) + segmentSeparator;
	addToChangelog({ caller: 'ORUtoMDM', changes: changes });
	return new XML(serializer.toXML(hl7String));
}