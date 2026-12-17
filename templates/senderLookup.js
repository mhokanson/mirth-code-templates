/**
    Determines the sending organization for an inbound message by matching fields
    extracted from the message against this channel's possible_matches, as defined in
    org_match_rules. Which extraction/matching path to use is read from the
    channel's own "type" field in that file, rather than passed in by the caller --
    channelId is the only thing every message already knows for free.

    @param {xml} msg - the message object
    @return {obj} the matched sending_org
*/
function senderLookup(msg){

    // Candidates are tried in the order given; for each candidate, rules are tried in
    // possible_matches array order. Returns the first hit as {candidate, rule}, or null.
    // (This is why CCD's candidate array order below still matters for priority, same as
    // it did in the original nested-dictionary version.)
    function findMatch(match_template, fingerprint, possibleMatches) {
        for (var p = 0; p < possibleMatches.length; p++) {
            var bad = false;

            // if ($('isDebug') == true) {
            //     logger.debug("senderLookup :: testing candidate " + JSON.stringify(fingerprint) +
            //         " against rule " + JSON.stringify(possibleMatches[p].match_criteria));
            // }

            for each(key in Object.keys(match_template)){
                // null in match_criteria is a wildcard -- matches anything, so skip
                // straight past it instead of calling .toUpperCase() on a null
                var expected = possibleMatches[p].match_criteria[key];
                if (expected === null) { continue; }
                expected = expected.toString().toUpperCase();

                var actual = fingerprint[key];
                actual = (actual === null || actual === undefined) ? null : actual.toString().toUpperCase();

                // if any of the values don't match flag the possibile match to "bad"
                if(![actual, null].includes(expected)){
                    bad = true;
                    break;
                }
            }

            if(bad == true){
                continue;
            } else {
                return possibleMatches[p].sending_org;
            }
        }

        return null;
    }


    var channel_rules = $g("org_match_rules")[channelId];
    if (typeof channel_rules == "string") {
        channel_rules = JSON.parse(channel_rules);
    }
    
    if(channel_rules.type == "CCD"){
        // Priority order matters here: this mirrors the original code's precedence --
        // healthCareFacility is trusted before custodian, before author, and so on.
        var CCD_CANDIDATE_SOURCES = [
            {
                "section": "componentOf.encompassingEncounter.location.healthCareFacility",
                "ids":     msg.*::componentOf.*::encompassingEncounter.*::location.*::healthCareFacility.*::id || null,
                "name":    msg.*::componentOf.*::encompassingEncounter.*::location.*::healthCareFacility.*::location.*::name || null
            },
            {
                "section": "custodian.assignedCustodian.representedCustodianOrganization",
                "ids":     msg.*::custodian.*::assignedCustodian.*::representedCustodianOrganization.*::id || null,
                "name":    msg.*::custodian.*::assignedCustodian.*::representedCustodianOrganization.*::name || null
            },
            {
                "section": "author.assignedAuthor.representedOrganization",
                "ids":     msg.*::author.*::assignedAuthor.*::representedOrganization.*::id || null,
                "name":    msg.*::author.*::assignedAuthor.*::representedOrganization.*::name || null
            },
            {
                "section": "componentOf.encompassingEncounter.location.healthCareFacility.serviceProviderOrganization",
                "ids":     msg.*::componentOf.*::encompassingEncounter.*::location.*::healthCareFacility.*::serviceProviderOrganization.*::id || null,
                "name":    msg.*::componentOf.*::encompassingEncounter.*::location.*::healthCareFacility.*::serviceProviderOrganization.*::name || null
            },
            {
                "section": "recordTarget.patientRole.providerOrganization",
                "ids":     msg.*::recordTarget.*::patientRole.*::providerOrganization.*::id || null,
                "name":    msg.*::recordTarget.*::patientRole.*::providerOrganization.*::name || null
            }
        ];
        CCD_CANDIDATE_SOURCES = CCD_CANDIDATE_SOURCES.filter(candidate => candidate.ids != null)

        var candidates = [];
        for(var i = 0; i < CCD_CANDIDATE_SOURCES.length; i++){
            var active_candidate_elements = CCD_CANDIDATE_SOURCES[i];
            var active_candidate_name = active_candidate_elements.name.toString().trim()

            for(var j = 0; j < active_candidate_elements.ids.length(); j++){
                candidates.push({
                    "ccda_section": active_candidate_elements.section,
                    "name": active_candidate_name,
                    "oid": active_candidate_elements.ids[j].attribute("root").toString().trim(),
                    "extension": active_candidate_elements.ids[j].attribute("extension").toString().trim()
                });
            }
        }

        var match = null
        for(var c = 0; c < candidates.length; c++){
            var message_fingerprint = {"oid": candidates[c].oid, "extension": candidates[c].extension}
            match = findMatch(channel_rules.match_template, message_fingerprint, channel_rules.possible_matches);
            if(match) break;
        }
        if ($('isDebug') == true) {
            logger.debug("senderLookup :: message_fingerprint: '" + JSON.stringify(message_fingerprint)+"'");
        }
        if(match != null){
            return match;
        } else {
            // Hospital A CCDs whose only ID is the org-level one (no department) are Hospital A itself.
            // Any other ID, such as a new department's, falls through to the error below.
            // Blank IDs (an empty or nullFlavor <id/>, e.g. a healthCareFacility with no
            // department) identify nothing, so they are skipped.
            if(String(channelId) === "00000000-0000-0000-0000-000000000003"){
                var orgIdSeen = false;
                var onlyOrgId = true;
                for(var a = 0; a < candidates.length; a++){
                    if(candidates[a].oid === "" && candidates[a].extension === ""){ continue; }
                    if(candidates[a].oid === "2.16.840.1.113883.3.99999.1" && candidates[a].extension === "1"){
                        orgIdSeen = true;
                    } else {
                        onlyOrgId = false;
                    }
                }
                if(orgIdSeen && onlyOrgId){
                    return { "sending_org_name": "Hospital A", "sending_org_id": "1234567893", "facility_set_id": "1234567893", "mrn_issuing_authority": "1234567893", "filter": false, "lockdown": false };
                }
            }
            channelMap.put("messageForReview",msg.toString())
            channelMap.put("fingerprint",JSON.stringify(message_fingerprint))
            // Every OID/extension pair tried, with its section and organization name, for review
            channelMap.put("senderCandidates",JSON.stringify(candidates))
            throw new java.lang.Exception("senderLookup :: No mapping found!");
        }
    } else if(channel_rules.type == "HL7v2"){
        var HL7V2_FIELD_VALUES = {
            "MSH-3.1": msg["MSH"]["MSH.3"]["MSH.3.1"] ? msg["MSH"]["MSH.3"]["MSH.3.1"].toString().toUpperCase() : null,
            "MSH-4.1": msg["MSH"]["MSH.4"]["MSH.4.1"] ? msg["MSH"]["MSH.4"]["MSH.4.1"].toString().toUpperCase() : null,
            "MSH-9.1": msg["MSH"]["MSH.9"]["MSH.9.1"] ? msg["MSH"]["MSH.9"]["MSH.9.1"].toString().toUpperCase() : null,
            "PID-3.5": (msg['PID']['PID.3'].length() > 1 ? msg["PID"]["PID.3"][0]["PID.3.5"].toString().toUpperCase() : msg["PID"]["PID.3"]["PID.3.5"].toString().toUpperCase()),
            "PD1-4.1": msg["PD1"]["PD1.4"]["PD1.4.1"] ? msg["PD1"]["PD1.4"]["PD1.4.1"].toString().toUpperCase() : null,
            "PV1-3.1": msg["PV1"]["PV1.3"]["PV1.3.1"] ? msg["PV1"]["PV1.3"]["PV1.3.1"].toString().toUpperCase() : null,
            "PV1-3.4": msg["PV1"]["PV1.3"]["PV1.3.4"] ? msg["PV1"]["PV1.3"]["PV1.3.4"].toString().toUpperCase() : null,
            "PV1-7.1": msg["PV1"]["PV1.7"]["PV1.7.1"] ? msg["PV1"]["PV1.7"]["PV1.7.1"].toString().toUpperCase() : null,
            "EVN-5.9": msg["EVN"]["EVN.5"]["EVN.5.9"] ? msg["EVN"]["EVN.5"]["EVN.5.9"].toString().toUpperCase() : null,
            "PD1-3.3": msg["PD1"]["PD1.3"]["PD1.3.3"] ? msg["PD1"]["PD1.3"]["PD1.3.3"].toString().toUpperCase() : null
        };

        // Cast to string and back to make a copy, rather than a reference
        var message_fingerprint = JSON.parse(JSON.stringify(channel_rules.match_template));

        for(var k = 0; k < Object.keys(message_fingerprint).length; k++){
            var key = Object.keys(message_fingerprint)[k];
            message_fingerprint[key] = HL7V2_FIELD_VALUES[key];
        }

            if ($('isDebug') == true) {
                logger.debug("senderLookup :: message_fingerprint: '" + JSON.stringify(message_fingerprint)+"'");
            }
        var match = null
        match = findMatch(channel_rules.match_template, message_fingerprint, channel_rules.possible_matches);


        if(match != null){
            return match;
        } else {
            // Convert the e4x object to a string
            var hl7String = JSON.stringify(SerializerFactory.getSerializer('HL7V2').fromXML(msg));
            // drop leading and trailing quotes from JSON.stringify and fix newlines
            hl7String = hl7String.substring(1, hl7String.length - 1).replace(/\\r/g, "\n");

            channelMap.put("messageForReview",hl7String)
            channelMap.put("fingerprint",JSON.stringify(message_fingerprint))
            throw new java.lang.Exception("senderLookup :: No mapping found!");
        }
    } else {
        throw new java.lang.Exception("Unknown channel type: " + channel_rules.type);
    }
}