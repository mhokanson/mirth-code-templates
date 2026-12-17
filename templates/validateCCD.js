/**
CDA/CCD/C-CDA Validation Code Template for Mirth Connect

Usage (in a transformer):
	var result = validateCCD(msg);           // pass msg directly (preferred)
	var result = validateCCD(msg.toString()); // or a raw XML string

	// Warnings are available on success; errors cause an exception to be thrown.
	if (result.warnings.length > 0) {
		logger.warn("CCD validation warnings: " + JSON.stringify(result.warnings));
	}

Returns on success:
	{
		valid:    true
		warnings: [string]  - conformance concerns that may not break processing
	}

Throws on failure:
	java.lang.Exception with a numbered list of all errors (and warnings, if any)

	
	@param {xml}/{String} msg - the message object
	@return {obj} the results of the validation
**/
function validateCCD(input) {

    var errors   = [];
    var warnings = [];
    var missingPatientName = false;

    // -- Helper -----------------------------------------------------------------
    // A role/organization may carry several <id> elements (e.g. a local MRN plus
    // an NPI, or a placeholder followed by real identifiers). Conformance only
    // requires that *one* be usable, so we scan the whole list rather than assuming
    // id[0] is the meaningful one. A nullFlavor id counts as acceptable, matching
    // the C-CDA pattern used elsewhere in this validator. Any <id> that has neither
    // a 'root' nor a nullFlavor is surfaced as a warning rather than failing the
    // document, since a valid sibling id still identifies the entity.
    function hasUsableId(idList, label) {
        var usable = false;
        for (var i = 0; i < idList.length(); i++) {
            var node = idList[i];
            if (node.@nullFlavor.toString() !== "" || node.@root.toString() !== "") {
                usable = true;
            } else {
                warnings.push(label + "/<id>[" + i + "] has an empty 'root' attribute");
            }
        }
        return usable;
    }

    // -- Namespace setup -------------------------------------------------------
    // Without this, E4X element lookups silently return empty results.
    var ns = new Namespace("urn:hl7-org:v3");
    default xml namespace = ns;

    // -- Parse guard -----------------------------------------------------------
    // Accept either an E4X XML object (e.g. Mirth's msg) or a raw XML string.
    var doc;
    if (input instanceof XML) {
        doc = input;
    } else {
        try {
            doc = new XML(input);
        } catch (e) {
            throw new java.lang.Exception("Document is not well-formed XML: " + e.message);
        }
    }

    // =========================================================================
    // 1. DOCUMENT ROOT
    // =========================================================================

    if (doc.localName() !== "ClinicalDocument") {
        throw new java.lang.Exception(
            "Root element must be <ClinicalDocument> (found <" + doc.localName() + ">)"
        );
    }

    // =========================================================================
    // 2. DOCUMENT IDENTITY & INTEGRITY
    // =========================================================================

    // <id> - unique document identifier
    if (doc.id.length() === 0) {
        errors.push("Missing required <id> (document unique identifier)");
    } else {
        if (doc.id.@root.toString() === "") {
            errors.push("<id> is missing required 'root' attribute");
        }
    }

    // <code> - document type; LOINC 34133-9 = CCD
    if (doc.code.length() === 0) {
        errors.push("Missing required <code> (document type)");
    } else {
        var docCode = doc.code.@code.toString();
        if (docCode === "") {
            errors.push("<code> is missing required 'code' attribute");
        } else if (docCode !== "34133-9") {
            warnings.push("<code> value '" + docCode + "' does not match expected CCD LOINC code 34133-9");
        }
        if (doc.code.@codeSystem.toString() === "") {
            warnings.push("<code> is missing 'codeSystem' attribute (expected 2.16.840.1.113883.6.1 for LOINC)");
        }
    }

    // <effectiveTime> - document creation time
    if (doc.effectiveTime.length() === 0) {
        errors.push("Missing required <effectiveTime>");
    } else {
        var effectiveTimeVal = doc.effectiveTime.@value.toString();
        if (effectiveTimeVal === "") {
            errors.push("<effectiveTime> is missing required 'value' attribute");
        } else if (effectiveTimeVal.length < 8) {
            warnings.push("<effectiveTime> value should be at least YYYYMMDD precision");
        }
    }

    // <confidentialityCode>
    if (doc.confidentialityCode.length() === 0) {
        errors.push("Missing required <confidentialityCode>");
    } else {
        if (doc.confidentialityCode.@code.toString() === "") {
            warnings.push("<confidentialityCode> is missing 'code' attribute");
        }
    }

    // <languageCode>
    if (doc.languageCode.length() === 0) {
        warnings.push("Missing <languageCode> (recommended; e.g. 'en-US')");
    }

    // <realmCode>
    if (doc.realmCode.length() === 0) {
        warnings.push("Missing <realmCode> (expected 'US' for US realm documents)");
    }

    // <templateId> - at least one should be present for C-CDA
    if (doc.templateId.length() === 0) {
        warnings.push("No <templateId> found; expected at least one for C-CDA conformance");
    }

    // =========================================================================
    // 3. RECORD TARGET / PATIENT IDENTITY
    // =========================================================================

    if (doc.recordTarget.length() === 0) {
        errors.push("Missing required <recordTarget>");
    } else {
        var patientRole = doc.recordTarget[0].patientRole;

        if (patientRole.length() === 0) {
            errors.push("Missing required <patientRole> within <recordTarget>");
        } else {

            // Patient identifier - scan all <id> elements; pass if any is usable.
            if (patientRole.id.length() === 0) {
                errors.push("Missing required <id> within <patientRole>");
            } else if (!hasUsableId(patientRole.id, "<patientRole>")) {
                errors.push("<patientRole> has no <id> with a 'root' attribute");
            }

            // <patient>
            var patient = patientRole.patient;
            if (patient.length() === 0) {
                errors.push("Missing required <patient> within <patientRole>");
            } else {

                // Patient name - missing given/family means we can't safely process this
                // patient, but rather than throwing an error that needs manual cleanup,
                // the message gets filtered (destinations removed) down in the RESULT
                // block once full validation has run.
                if (patient.name.length() === 0) {
                    warnings.push("Missing <name> within <patient>; message will be filtered (no destinations)");
                    missingPatientName = true;
                } else {
                    var pName = patient.name[0];
                    if (pName.given.length() === 0) {
                        warnings.push("Missing <given> name within <patient>/<name>; message will be filtered (no destinations)");
                        missingPatientName = true;
                    }
                    if (pName.family.length() === 0) {
                        warnings.push("Missing <family> name within <patient>/<name>; message will be filtered (no destinations)");
                        missingPatientName = true;
                    }
                }

                // Administrative gender
                if (patient.administrativeGenderCode.length() === 0) {
                    errors.push("Missing required <administrativeGenderCode> within <patient>");
                } else {
                    // Skip code checks when nullFlavor is present - nullFlavor is a
                    // valid C-CDA pattern for unknown or unavailable gender values and
                    // does not require a code attribute.
                    if (patient.administrativeGenderCode.@nullFlavor.toString() === "") {
                        var genderCode = patient.administrativeGenderCode.@code.toString();
                        if (genderCode === "") {
                            errors.push("<administrativeGenderCode> is missing required 'code' attribute");
                        } else if (genderCode !== "M" && genderCode !== "F" && genderCode !== "UN") {
                            warnings.push("<administrativeGenderCode> code '" + genderCode + "' is not a recognized HL7 value (M, F, UN)");
                        }
                    }
                }

                // Date of birth
                if (patient.birthTime.length() === 0) {
                    errors.push("Missing required <birthTime> within <patient>");
                } else {
                    var birthTimeVal = patient.birthTime.@value.toString();
                    if (birthTimeVal === "") {
                        errors.push("<birthTime> is missing required 'value' attribute");
                    } else if (birthTimeVal.length < 8) {
                        warnings.push("<birthTime> value should be at least YYYYMMDD precision (found: '" + birthTimeVal + "')");
                    }
                }

                // Race and ethnicity - warnings only; required by some C-CDA profiles
                if (patient.raceCode.length() === 0) {
                    warnings.push("Missing <raceCode> within <patient> (required by some C-CDA profiles)");
                }
                if (patient.ethnicGroupCode.length() === 0) {
                    warnings.push("Missing <ethnicGroupCode> within <patient> (required by some C-CDA profiles)");
                }
            }

            // Patient address
            if (patientRole.addr.length() === 0) {
                warnings.push("Missing <addr> within <patientRole> (recommended)");
            }

            // Patient telecom
            if (patientRole.telecom.length() === 0) {
                warnings.push("Missing <telecom> within <patientRole> (recommended)");
            }
        }
    }

    // =========================================================================
    // 4. AUTHOR & PROVENANCE
    // =========================================================================

    if (doc.author.length() === 0) {
        errors.push("Missing required <author>");
    } else {
        for (var a = 0; a < doc.author.length(); a++) {
            var author = doc.author[a];
            var authorLabel = "author[" + a + "]";

            // <time>
            if (author.time.length() === 0) {
                errors.push("Missing required <time> within " + authorLabel);
            } else if (author.time.@value.toString() === "") {
                errors.push("<time> in " + authorLabel + " is missing required 'value' attribute");
            }

            // <assignedAuthor>
            var assignedAuthor = author.assignedAuthor;
            if (assignedAuthor.length() === 0) {
                errors.push("Missing required <assignedAuthor> within " + authorLabel);
            } else {
                // Scan all <id> elements; pass if any carries a root or nullFlavor.
                // nullFlavor is a valid C-CDA pattern for unknown/unavailable ids.
                if (assignedAuthor.id.length() === 0) {
                    errors.push("Missing required <id> within " + authorLabel + "/<assignedAuthor>");
                } else if (!hasUsableId(assignedAuthor.id, authorLabel + "/<assignedAuthor>")) {
                    errors.push("<id> in " + authorLabel + "/<assignedAuthor> is missing required 'root' attribute (no usable <id> found)");
                }

                // Must have either a person or a device
                var hasPerson = assignedAuthor.assignedPerson.length() > 0;
                var hasDevice = assignedAuthor.assignedAuthoringDevice.length() > 0;
                if (!hasPerson && !hasDevice) {
                    errors.push(authorLabel + "/<assignedAuthor> must contain either <assignedPerson> or <assignedAuthoringDevice>");
                }

                // Represented organization is recommended
                if (assignedAuthor.representedOrganization.length() === 0) {
                    warnings.push("Missing <representedOrganization> within " + authorLabel + "/<assignedAuthor> (recommended)");
                }
            }
        }
    }

    // =========================================================================
    // 5. CUSTODIAN
    // =========================================================================

    if (doc.custodian.length() === 0) {
        errors.push("Missing required <custodian>");
    } else {
        var assignedCustodian = doc.custodian[0].assignedCustodian;
        if (assignedCustodian.length() === 0) {
            errors.push("Missing required <assignedCustodian> within <custodian>");
        } else {
            var custodianOrg = assignedCustodian.representedCustodianOrganization;
            if (custodianOrg.length() === 0) {
                errors.push("Missing required <representedCustodianOrganization> within <assignedCustodian>");
            } else {
                // Scan all <id> elements; pass if any has a usable 'root' (or nullFlavor).
                if (custodianOrg.id.length() === 0) {
                    errors.push("Missing required <id> within <representedCustodianOrganization>");
                } else if (!hasUsableId(custodianOrg.id, "<representedCustodianOrganization>")) {
                    errors.push("<representedCustodianOrganization> has no <id> with a 'root' attribute (found "
                        + custodianOrg.id.length() + " <id> element(s), none usable)");
                }
                if (custodianOrg.name.length() === 0) {
                    warnings.push("Missing <name> within <representedCustodianOrganization> (recommended)");
                }
            }
        }
    }

    // =========================================================================
    // 6. DOCUMENT BODY
    // =========================================================================

    var component = doc.component;
    if (component.length() === 0) {
        errors.push("Missing required <component> (document body)");
    } else {
        var hasStructuredBody = component.structuredBody.length() > 0;
        var hasNonXMLBody     = component.nonXMLBody.length() > 0;

        if (!hasStructuredBody && !hasNonXMLBody) {
            errors.push("<component> must contain either <structuredBody> or <nonXMLBody>");
        }

        if (hasStructuredBody) {
            var sections = component.structuredBody.component;

            if (sections.length() === 0) {
                errors.push("<structuredBody> contains no <component>/<section> elements");
            } else {

                // Check each section for baseline conformance
                for (var s = 0; s < sections.length(); s++) {
                    var section = sections[s].section;
                    var sectionLabel = "structuredBody/component[" + s + "]/section";

                    if (section.length() === 0) {
                        errors.push("<component>[" + s + "] is missing a <section> element");
                        continue;
                    }

                    if (section.templateId.length() === 0) {
                        warnings.push(sectionLabel + " has no <templateId>");
                    }

                    if (section.code.length() === 0) {
                        warnings.push(sectionLabel + " is missing <code>");
                    }

                    if (section.title.length() === 0) {
                        warnings.push(sectionLabel + " is missing <title>");
                    }

                    if (section.text.length() === 0) {
                        warnings.push(sectionLabel + " is missing required narrative <text> block");
                    }
                }

                // Check for the three required CCD sections by LOINC code
                var sectionCodes = [];
                for (var sc = 0; sc < sections.length(); sc++) {
                    var codeVal = sections[sc].section.code.@code.toString();
                    if (codeVal !== "") {
                        sectionCodes.push(codeVal);
                    }
                }

                var requiredSections = {
                    "48765-2": "Allergies and Adverse Reactions",
                    "10160-0": "Medications",
                    "11450-4": "Problem List"
                };

                for (var loinc in requiredSections) {
                    if (sectionCodes.indexOf(loinc) === -1) {
                        warnings.push("Recommended CCD section missing: " + requiredSections[loinc] + " (LOINC " + loinc + ")");
                    }
                }
            }
        }
    }

    // =========================================================================
    // RESULT
    // =========================================================================

    channelMap.put("ccd_validation_errors", errors);
    channelMap.put("ccd_validation_warnings", warnings);

    if (errors.length > 0) {
        channelMap.put("msg_for_review", String(input));
        var errorSummary = "CCD Validation Failed (" + errors.length + " error(s)):\n" +
            errors.map(function(e, i) { return (i + 1) + ". " + e; }).join("\n");

        if (warnings.length > 0) {
            errorSummary += "\n\nWarnings (" + warnings.length + "):\n" +
                warnings.map(function(w, i) { return (i + 1) + ". " + w; }).join("\n");
        }

        throw new java.lang.Exception(errorSummary);
    }

    if (missingPatientName) {
        var destinationsRemoved = destinationSet.removeAll();
        if (!destinationsRemoved) {
            throw new java.lang.Exception("Patient name missing; message should be filtered out of all destinations, but no destinations were removed!");
        }
        return { valid: true, warnings: warnings };
    }

    return {
        valid:    true,
        warnings: warnings
    };
}