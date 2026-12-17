# validateCCD

A CCD that is missing its patient, author or custodian causes trouble far downstream, where it is harder to trace. This template checks a CDA, CCD or C-CDA document for baseline conformance as it arrives: document identity, patient identity and demographics, author, custodian and body sections. Errors are collected, not thrown one at a time, so a single exception lists every problem with the document. Softer concerns come back as warnings. A document with no patient name is filtered rather than errored.

## Signature

```javascript
validateCCD(input)
```

| Parameter | Type | Description |
| --- | --- | --- |
| `input` | E4X XML or String | The document: Mirth's `msg` (preferred) or a raw XML string. |

Returns `{ valid: true, warnings: [...] }` on success. Throws a `java.lang.Exception` with a numbered list of all errors (and warnings) on failure. Also puts `ccd_validation_errors` and `ccd_validation_warnings` in the channel map, and `msg_for_review` when there are errors.

## Checks

| Area | Errors | Warnings |
| --- | --- | --- |
| Root | not `<ClinicalDocument>` (thrown at once) | |
| Header | missing `id`/`@root`, `code`/`@code`, `effectiveTime`/`@value`, `confidentialityCode` | code not LOINC 34133-9, no codeSystem, time below day precision, no `languageCode`, `realmCode` or `templateId` |
| Patient | missing `recordTarget`, `patientRole`, usable `id`, `patient`, `administrativeGenderCode`, `birthTime` | gender not M/F/UN, birth time below day precision, no race, ethnicity, address or telecom |
| Author | missing `author`, `time`, `assignedAuthor`, usable `id`, person or device | no `representedOrganization` |
| Custodian | missing `assignedCustodian`, `representedCustodianOrganization`, usable `id` | no organization name |
| Body | no `component`, no structured or non-XML body, no sections | section without templateId, code, title or text; Allergies (48765-2), Medications (10160-0) or Problems (11450-4) missing |

## Usage

In a source transformer:

```javascript
var result = validateCCD(msg);
if (result.warnings.length > 0) {
    channelMap.put('ccd_warnings', result.warnings.join('\n'));
}
```

## Example

A document whose custodian has only `<id extension="123"/>` and whose patient has no `<birthTime>` throws:

```
CCD Validation Failed (2 error(s)):
1. Missing required <birthTime> within <patient>
2. <representedCustodianOrganization> has no <id> with a 'root' attribute (found 1 <id> element(s), none usable)

Warnings (2):
1. Missing <raceCode> within <patient> (required by some C-CDA profiles)
2. <representedCustodianOrganization>/<id>[0] has an empty 'root' attribute
```

## Gotchas

- A missing patient name (no `<name>`, `<given>` or `<family>`) is a warning, and the message is filtered by `destinationSet.removeAll()`. That only works where `destinationSet` exists: the source filter or transformer. Elsewhere it throws.
- An element may carry several `<id>` elements; the check passes if any one has a `root` or a `nullFlavor`. Unusable siblings are reported as warnings.
- `nullFlavor` on `administrativeGenderCode` skips the code check.
- The function sets `default xml namespace` to `urn:hl7-org:v3` so E4X lookups find the HL7 elements; without it they silently return nothing.
- Warnings appear in the order the checks run, so the warning list in a real failure is usually longer than the example.
