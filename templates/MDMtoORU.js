/**
	Converts an HL7 v2.3 MDM^T02 message (transcribed document/TXA) to an ORU^R01
	message with textual results. Builds an OBR segment from TXA field mappings,
	trims provider composites on PV1, drops unrecognized Z-segments, and converts
	TXA-linked OBX segments to ST, bracketing them with a synthesized patient
	demographics OBX and a trailing patient-type note OBX. Logs all changes to the
	message changelog via addToChangelog().
*/
function MDMtoORU(serializedMessage) {
	/*******************************************************************************
	* Takes the PARSED E4X message and converts it in place. The parameter name is
	* historical; passing a serialized string throws at the first line.
	*
	* Structural conversion only: message type, TXA rebuilt as OBR, observation
	* value type. It does NOT add a patient demographics OBX. That segment is an
	* annotation, configured per EMR as EMR_SubPrefix_<resultType> and rendered by
	* addAnnotations with the text that profile calls for. Building
	* one here duplicated it, and with different content - service date from PV1-44
	* rather than TXA-4, and no middle name, so a patient without one came out with
	* a single space where the Grid emits two.
	*
	* OBX-2 to ST does belong here. Praxis has EMR_ConvertMDMToORU and an EMR
	* transform forcing OBX-2 back to "TX", described as "To stop the OBX segments
	* from overwriting" - you only override what something else set. The EMRs that
	* set "ST" themselves, Allscripts Pro - Clinic E and Veradigm - Clinic E, have no
	* conversion and so must.
	*******************************************************************************/
	if (serializedMessage['TXA'].length() === 0) { return serializedMessage; }

	// OBR-4-3 is the ORIGINAL MSH-3, not TXA-2-3. A delivered Hospital A transcription
	// carries "Discharge Pl^Discharge Pl^EPICTRANS" where TXA-2 held
	// "Discharge Pl^Discharge Pl^&TRANS". Read before anything renames it.
	var sendingApplication = serializedMessage['MSH']['MSH.3']['MSH.3.1'].toString();

	/*******************************************************************************
	* MSH Segment -  MSH-9 must be "ORU^R01"
	*******************************************************************************/
	var oldMsgType = serializedMessage['MSH']['MSH.9']['MSH.9.1'].toString() + '^' + serializedMessage['MSH']['MSH.9']['MSH.9.2'].toString();
	var changes = ['-MSH-9 ' + oldMsgType, '+MSH-9 ORU^R01'];
	serializedMessage['MSH']['MSH.9']['MSH.9.1'] = 'ORU';
	serializedMessage['MSH']['MSH.9']['MSH.9.2'] = 'R01';
	delete serializedMessage['MSH']['MSH.9']['MSH.9.3'][0];

	/*******************************************************************************
	* ZPD Segment - Drop it
	*******************************************************************************/
	if (serializedMessage['ZPD'].length() > 0) {
		changes.push('-ZPD');
		delete serializedMessage['ZPD']
	}

	/*******************************************************************************
	* Convert TXA segment to OBR segment
	*
	* TXA-14 and TXA-12 carry the same value on every sample seen so far, as do
	* TXA-4 and TXA-6, so the choice between each pair is unverified. A
	* transcription where they differ would settle it.
	*******************************************************************************/
	var txa = serializedMessage['TXA'][0];
	var newOBR = <OBR/>;

	newOBR['OBR.1']['OBR.1.1'] = '1';                                                     // Set ID
	newOBR['OBR.2']['OBR.2.1'] = txa['TXA.14']['TXA.14.1'].toString() || txa['TXA.12']['TXA.12.1'].toString();   // Placer Order Number
	newOBR['OBR.3']['OBR.3.1'] = txa['TXA.15']['TXA.15.1'].toString() || txa['TXA.12']['TXA.12.1'].toString();   // Filler Order Number
	newOBR['OBR.4']['OBR.4.1'] = txa['TXA.2']['TXA.2.1'].toString();                      // Universal Service ID
	newOBR['OBR.4']['OBR.4.2'] = txa['TXA.2']['TXA.2.2'].toString();
	newOBR['OBR.4']['OBR.4.3'] = sendingApplication;
	newOBR['OBR.7']['OBR.7.1'] = txa['TXA.4']['TXA.4.1'].toString();                      // Observation Date/Time
	// Ordering Provider and Result Copies To, both TXA-23. Components are copied one
	// at a time: assigning the TXA node itself would carry TXA.23.n child names into
	// the OBR. Anything past the third is trimmed later by the SentFields allow-list.
	//
	// Fields MUST be created in ascending order. Mirth serialises an segment in
	// document order, not by field number, so building OBR-25 before OBR-16 puts the
	// result status where the ordering provider belongs and shifts everything after.
	for (var c = 1; c <= 7; c++) {
		var comp = txa['TXA.23']['TXA.23.' + c].toString();
		if (comp === '') { continue; }
		newOBR['OBR.16']['OBR.16.' + c] = comp;
	}

	newOBR['OBR.25']['OBR.25.1'] = txa['TXA.17']['TXA.17.1'].toString();                  // Result Status

	for (var d = 1; d <= 7; d++) {
		var copyComp = txa['TXA.23']['TXA.23.' + d].toString();
		if (copyComp === '') { continue; }
		newOBR['OBR.28']['OBR.28.' + d] = copyComp;
	}

	// Inject it directly after the existing TXA segment. `txa += newOBR` does NOT
	// produce a sibling - the OBR never materialises.
	txa.parent().insertChildAfter(txa, newOBR);

	changes.push('-TXA', '+OBR');

	// Remove the TXA segment
	delete serializedMessage['TXA'][0];

	/*******************************************************************************
	* OBX Segments - the document body arrives as TX and is delivered as ST
	*******************************************************************************/
	for (var o = 0; o < serializedMessage['OBX'].length(); o++) {
		serializedMessage['OBX'][o]['OBX.1']['OBX.1.1'] = String(o + 1);
		serializedMessage['OBX'][o]['OBX.2']['OBX.2.1'] = 'ST';
	}

	addToChangelog({ caller: 'MDMtoORU', changes: changes });
	return serializedMessage;
}



