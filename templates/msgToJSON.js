/**
    Takes an e4x-encoded message and converts it to the JSON payload that
	the store_JSON_payload procedure expects, along with routing data obtained
	from the channel's "org_match_rules" entry

    @param {xml} msg_obj - the e4x message object
    @return {null} - all outputs are stored in the channelMap
*/
function msgToJSON(msg_obj){
	function validatePayload(value, schema, path){
		if(schema === "array"){
			if(!Array.isArray(value)){
				throw new java.lang.Exception("msgToJSON :: expected array at " + path);
			}
			return;
		}

		if(typeof schema === "string"){
			if(typeof value !== schema || value === ""){
				throw new java.lang.Exception("msgToJSON :: expected non-empty " + schema + " at " + path);
			}
			return;
		}

		if(value === null || typeof value !== "object" || Array.isArray(value)){
			throw new java.lang.Exception("msgToJSON :: expected object at " + path);
		}

		for(var key in schema){
			validatePayload(value[key], schema[key], path + "." + key);
		}
	}


	var msg_type =  String($g("org_match_rules")[channelId].type)
	var sending_org = JSON.parse($c('sending_org'))
	var msg_string = ""

	var MSG_STORE_HINTS_MAP = [
		{msg_type: "HL7v2", lockdown: false, msg_store_hint: "ADT" },
		{msg_type: "HL7v2", lockdown: true, msg_store_hint: "ADT_Lockdown" },
		{msg_type: "CCD", lockdown: false, msg_store_hint: "CCD" },
		{msg_type: "CCD", lockdown: true, msg_store_hint: "CCD_Lockdown" }
	]



	if(msg_type == "HL7v2"){
		msg_string = String(SerializerFactory.getSerializer('HL7V2').fromXML(msg_obj)).replace(/\r/g, '\n')
	} else if(msg_type == "CCD"){
		msg_string = String(SerializerFactory.getSerializer('HL7V3').fromXML(msg_obj)).replace(/\r/g, '\n')
	} else {
		throw new java.lang.Exception("msgToJSON :: channel type (HL7v2/CCD) not found!");
	}


	// Find in the hints map
	var hint_match = MSG_STORE_HINTS_MAP.find( map_item => map_item.msg_type == msg_type && map_item.lockdown === (sending_org.lockdown === true || sending_org.lockdown === "true") )
	if(!hint_match){
		throw new java.lang.Exception("msgToJSON :: no msg_store_hint match for msg_type=" + msg_type + " lockdown=" + sending_org.lockdown);
	}
	var msg_store_hint = hint_match.msg_store_hint

	channelMap.put("msg_store_hint", msg_store_hint)
	channelMap.put("stringified_msg", msg_string)


	// Build the payload
	var msg_metadata = {
		"msg_type": msg_type,
		"msg_store_hint": msg_store_hint,
		"sending_org": sending_org
	}

	var payload = {
		"metadata": msg_metadata,
		"msg": msg_string,
		"msg_changelog": JSON.parse($c("msg_changelog")),
		"patient_ids": $c("patient_ids")
	}

	// Final checks to make sure we have values in each property
	var PAYLOAD_PROPERTY_TYPES = {
	    "metadata": {
	        "msg_type": "string",
	        "msg_store_hint": "string",
	        "sending_org": {
	            "sending_org_name": "string",
	            "sending_org_id": "string",
	            "facility_set_id": "string"
	        }
	    },
	    "patient_ids": "array",
	    "msg_changelog": "array",
	    "msg": "string"
	}
	validatePayload(payload, PAYLOAD_PROPERTY_TYPES, "payload")

	// Send the JSON as plain ASCII: every character above U+007F becomes a \uXXXX escape.
	// The forwarder's TCP Sender, the repository's TCP Listener and its JDBC connection all use
	// their server's default charset, so any of them can misread a non-ASCII byte. ASCII
	// reads the same in every charset. store_JSON_payload's JSON_UNQUOTE turns
	// the escapes back into the original characters before MsgContent is written.
	// Characters above U+FFFF are two UTF-16 code units in JavaScript, so they become a
	// surrogate pair of escapes, which is still valid JSON.
	channelMap.put("msg_json", JSON.stringify(payload).replace(/[\u0080-\uffff]/g, function(c){
		return "\\u" + ("000" + c.charCodeAt(0).toString(16)).slice(-4);
	}));

	return;
}
