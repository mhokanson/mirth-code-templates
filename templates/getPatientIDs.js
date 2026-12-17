/**
	Extracts, attributes, and cleans up patient IDs from a single message,
	dispatching to the HL7v2 or CCD extractor based on the current channel's
	org_match_rules type. This is the only function meant to be called
	directly outside this library.

	Depends on: channelId, globalMap "org_match_rules"

	@param {XML} serialized_msg - The message, serialized to XML.
	@return {Object[]} patient_ids - Final list of {value, assigning_authority, match_fields}.
*/
function getPatientIDs(serialized_msg){
	/**
		MULTI-ID ATTRIBUTION: PHASE 1 - Extract

		Extracts patient ID values and their match metadata (MSH-4, authority,
		type_code) from the specified HL7v2 fields of a single message.

		Assumptions:
		* Each message will only contain a single PID segment
		* Repeating PID-3 field order doesn't matter for attribution

		@param {XML} serialized_msg - The HL7v2 message, serialized to XML.
		@param {String[]} fields_to_search - Segment-field pairs to pull IDs from, e.g. ["PID-2","PID-3"].
		@return {Object[]} patient_ids - Extracted IDs, each as {value, match_fields}.
	*/
	function extractHL7v2PatientIDs(serialized_msg, fields_to_search){
		var PATIENT_ID_FIELDS = {}

		var FIELD_RESOLVERS = {
			// only needed when the default segment.field lookup isn't specific enough
			// "PID-2": function(){ return serialized_msg['PID']['PID.2']['PID.2.1'].toString(); }
		};

		// If the fields_to_search values are basic (e.g. grab the whole PID-3
		// field) we can default that behavior in the loop.
		// If something more bespoke (e.g. grab `OBX[7].5.1.toString()` when 
		// `OBX-7-5` is passed in) then define that in FIELD_RESOLVERS as an
		// override
		for(var f = 0; f < fields_to_search.length; f++){
			var field_name = fields_to_search[f];

			// Extract the segment name from everything up to the first hyphen
			var segment = field_name.split("-")[0];        // "PID"

			// Convert the field name to Mirth syntax
			var location = field_name.replace("-", ".");   // "PID.2"

			// Check FIELD_RESOLVERS for an override, and if not found
			// grab the field from the message
			PATIENT_ID_FIELDS[location] = FIELD_RESOLVERS[field_name]
				? FIELD_RESOLVERS[field_name]()
				: serialized_msg[segment][location];
		}

		var patient_ids = []

		for(var f = 0; f < Object.keys(PATIENT_ID_FIELDS).length; f++){
			var field = Object.keys(PATIENT_ID_FIELDS)[f]

			var field_value = PATIENT_ID_FIELDS[field];

			// Handle repetitions
			for(var r = 0; r < field_value.length(); r++){
				var repetition = field_value[r]
				
				var patient_id = {
					"value": repetition[field+".1"].toString(),
					"match_fields": {
						"MSH-4": serialized_msg['MSH']['MSH.4']['MSH.4.1'].toString(),
						// E4X XMLList has no native .map() -- iterate with bracket indexing instead
						"authority": (function(){
							var authority_children = repetition[field+".4"].children();
							if (authority_children.length() <= 1) {
								return repetition[field+".4"].toString();
							}
							var parts = [];
							for (var c = 0; c < authority_children.length(); c++) {
								parts.push(authority_children[c].toString());
							}
							return parts.join("&");
						})(),
						"type_code": repetition[field+".5"].toString(),
						"message_location": field // + "["+r+"]"
					}
				}
				
				if(patient_id.value){
					patient_ids.push(patient_id)
				}
			}
		}

		return patient_ids;
	}

	/**
		MULTI-ID ATTRIBUTION: PHASE 1 - Extract (CCD)

		Extracts patient ID values and their root/OID from every
		recordTarget/patientRole/id element in a CCD.

		@param {XML} serialized_msg - The CCD, serialized to HL7v3/XML.
		@return {Object[]} patient_ids - Extracted IDs, each as {value, match_fields}.
	*/
	function extractCCDPatientIDs(serialized_msg){
		var patient_ids = []

		for(var i = 0; i < serialized_msg.*::recordTarget.*::patientRole.*::id.length(); i++){
			var id_element = serialized_msg.*::recordTarget.*::patientRole.*::id[i]
		
			var patient_id = {
				"value": String(id_element.@extension),
				"match_fields": {
					"root": String(id_element.@root),
					"message_location": "/ClinicalDocument/recordTarget/patientRole/id["+i+"]"
				}
			}
				
			if(patient_id.value){
				patient_ids.push(patient_id)
			}
		}

		return patient_ids;
	}

	/**
		MULTI-ID ATTRIBUTION: PHASE 2 - Attribute

		Attributes each extracted patient ID to an assigning authority by testing
		it against the current channel's org_match_rules.patient_ids.source_mappings.
		Unmatched IDs are logged (by their match_fields) to the outer missing_matches array.

		Depends on: channelId, globalMap "org_match_rules"

		@param {Object[]} patient_ids - IDs from the extract phase.
		@return {Object[]} patient_ids - Same array, with assigning_authority set where matched.
	*/
	function attributePatientIDs(patient_ids){
		for (var i = 0; i < patient_ids.length; i++) {
			var patient_id = patient_ids[i];

			for (var p = 0; p < $g("org_match_rules")[channelId].patient_ids.source_mappings.length; p++) {
				var match_criteria = $g("org_match_rules")[channelId].patient_ids.source_mappings[p].match_criteria;
				var bad = false;

				if ($('isDebug') == true) {
					logger.debug("getPatientIDs :: testing " + JSON.stringify(patient_id) +
						" against rule " + JSON.stringify(match_criteria));
				}

				var criteria_keys = Object.keys(match_criteria);
				for (var k = 0; k < criteria_keys.length; k++){
					var key = criteria_keys[k];
					// null in match_criteria is a wildcard -- matches anything, so skip
					// straight past it instead of calling .toUpperCase() on a null
					var expected = match_criteria[key];
					if (expected === null) { continue; }
					expected = expected.toString().toUpperCase();

					var actual = patient_id.match_fields[key];
					actual = (actual === null || actual === undefined) ? null : actual.toString().toUpperCase();

					// if any of the values don't match, flag the possible match to "bad"
					if(actual !== expected){
						bad = true;
						break;
					}
				}

				if(bad == true){
					continue;
				} else {
					patient_id.assigning_authority = $g("org_match_rules")[channelId].patient_ids.source_mappings[p].assigning_authority;
					patient_id.type = $g("org_match_rules")[channelId].patient_ids.source_mappings[p].type;
					break;
				}
			}

			// only record as "missing" if no source_mapping ever matched
			var missing_key = JSON.stringify(patient_id.match_fields);
			if (!patient_id.assigning_authority && !patient_id.type){
				channelMap.put("missing_authority_details",JSON.stringify(missing_key));
			}
		}

		return patient_ids;
	}

	/**
		MULTI-ID ATTRIBUTION: PHASE 3 - Cleanup

		Applies known-bad-pattern fixes to attributed IDs (SSN detection/junk
		SSN removal, Athena composite-ID splitting), then removes duplicates
		and any IDs that never got an assigning_authority.

		@param {Object[]} patient_ids - IDs from the attribute phase.
		@return {Object[]} patient_ids - Final, deduplicated, filtered list.
	*/
	function cleanupPatientIDs(patient_ids){
		/******************************************************************************
		* MULTI-ID ATTRIBUTION: PHASE 3 - Cleanup
		*  
		* Filter out "bad" IDs
		* Remove duplicate IDs
		* Remove IDs that slipped through with 'undefined' assigning_authority values
		* 
		* Assumptions:
		*   * 
		******************************************************************************/
		for(var i = (patient_ids.length - 1); i >= 0; i--){
			var current_id = patient_ids[i];
			if($("isDebug") == true){logger.debug("Checking the following ID: "+JSON.stringify(current_id))}
			
			// Attribute PID-3 values with the common format of SSNs to the SSA
			if( current_id.match_fields.message_location == "PID.3" &&
				current_id.assigning_authority != "SSA" && 
				current_id.value.match(/\d{3}-\d{2}-\d{4}/g) == current_id.value
			){
				patient_ids[i].assigning_authority = "SSA"
			}



			// If "SSA" is the assigning_authority but we have less than 9 digits we probably
			// have an incomplete SSN and need to drop it
			if(current_id.assigning_authority == "SSA"){

				var junk_ssns = [
					"000000000",
					"111111111",
					"222222222",
					"333333333",
					"444444444",
					"555555555",
					"666666666",
					"777777777",
					"888888888",
					"999999999",
					"000000000",
					"123456789",
					"987654321",
					"078051120",
					"219099999"
				]

				var digits = current_id.value.replace(/\D/g, "");
				if (digits.length != 9 || junk_ssns.includes(digits)) {
					patient_ids.splice(i, 1);
				}
			}

			// Athena does weird stuff with their values
			// The Athena channels, by channel ID (example IDs: the first is the HL7v2 channel)
			if(["00000000-0000-0000-0000-000000000001","00000000-0000-0000-0000-000000000002"].includes(channelId) &&
				current_id.assigning_authority == "AthenaHealth"){
				var athena_id_parts = current_id.value.split(".")
				var athena_practice_id = athena_id_parts.find(part => part.substr(0,1) == "a").replace("a-","")
				var athena_enterprise_patient_id = athena_id_parts.find(part => part.substr(0,1) == "E").replace("E-","")
				// var athena_local_patient_id = athena_id_parts.find(part => part.substr(0,1) == "P").replace("P-","")

				// Remove the original patient_id, as we'll make new ones
				patient_ids.splice(i, 1);

				// Grab all the Athena account IDs from the HL7v2 channel so we don't have to maintain the list
				// in multiple places
				var ATHENA_ACCOUNT_MAP = {}
				
				var athena_practices = $g("org_match_rules")["00000000-0000-0000-0000-000000000001"].possible_matches
				
				for(var a = 0; a < athena_practices.length; a++){
					ATHENA_ACCOUNT_MAP[athena_practices[a].match_criteria["MSH-4.1"]] = athena_practices[a].sending_org.sending_org_id
				}
				
				if(!ATHENA_ACCOUNT_MAP[athena_practice_id]){
					throw "Unaccounted-for Athena Account Number: '"+athena_practice_id+"'"
				}
				var new_entries = 1
				patient_ids.splice(i, 0, {
					"value": athena_enterprise_patient_id,
					"match_fields": current_id.match_fields,
					"assigning_authority": ATHENA_ACCOUNT_MAP[athena_practice_id],
					"type": "MRN"
				});

				if($("isDebug") == true){logger.debug("athena_enterprise_patient_id: '"+athena_enterprise_patient_id+"'")}

				patient_ids.splice(i, 0, {
					"value": athena_practice_id + "." + athena_enterprise_patient_id,
					"match_fields": current_id.match_fields,
					"assigning_authority": "000000001", // the vendor's TIN (example value)
					"type": "MRN"
				});
				new_entries++


				// Increment i to go back and check the two new IDs against any other cleanup rules
				i = i + new_entries;
			}
		}

		var seen_ids = {};
		for (var i = patient_ids.length - 1; i >= 0; i--) {
			// Deduplicate patient_ids on value + assigning_authority
			var dedup_key = patient_ids[i].value + "\u0000" + patient_ids[i].assigning_authority;
		
			if (seen_ids[dedup_key]) {
				patient_ids.splice(i, 1);
				continue;
			} else {
				seen_ids[dedup_key] = true;
			}


			// Remove "undefined" assigning_authority IDs
			if(!patient_ids[i].assigning_authority){
				patient_ids.splice(i, 1);
			}
		}

		return patient_ids;
	}

	









	
	/******************************************************************************
	* MULTI-ID ATTRIBUTION: PHASE 1
	*  
	* Extract patient IDs from a message's PID segment
	* 
	* Assumptions:
	*   * Each message will only contain a single PID segment
	*   * Repeating PID-3 field order doesn't matter for attribution
	******************************************************************************/
	switch($g("org_match_rules")[channelId]["type"]){
		case "HL7v2":
			var patient_ids = extractHL7v2PatientIDs(serialized_msg, $g("org_match_rules")[channelId].patient_ids.fields_to_search);
			break;
		case "CCD":
			var patient_ids = extractCCDPatientIDs(serialized_msg);
	}


	/******************************************************************************
	* MULTI-ID ATTRIBUTION: PHASE 2
	*  
	* Attribute each ID to an originating system
	* 
	* Assumptions:
	*   * 
	******************************************************************************/
	patient_ids = attributePatientIDs(patient_ids);

	/******************************************************************************
	* MULTI-ID ATTRIBUTION: PHASE 3 - Cleanup
	*  
	* Filter out "bad" IDs based on known bad patterns for the assigning_authority
	* Remove duplicate IDs from different message locations
	* Remove IDs that slipped through with 'undefined' assigning_authority values
	* 
	* Assumptions:
	*   * 
	******************************************************************************/
	patient_ids = cleanupPatientIDs(patient_ids);
	channelMap.put("raw_patient_ids",JSON.stringify(patient_ids))

	// Remove unnecessary data from the array
	patient_ids.forEach(obj => {
		delete obj.match_fields; 
	});

	return patient_ids;
}