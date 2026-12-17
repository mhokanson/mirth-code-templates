# senderLookup

An HIE receives feeds where one channel carries messages for many organizations, and the sender has to be worked out from the message itself: a sending facility code in MSH-4, a location in PV1-3, or an organization OID somewhere in a CCD header. This template builds a fingerprint from the fields the channel's rules care about and matches it against an ordered list of known senders, returning the first match. Matching rules are data in a global map, so onboarding a new sender is a configuration change, not a code change.

## Signature

```javascript
senderLookup(msg)
```

| Parameter | Type | Description |
| --- | --- | --- |
| `msg` | E4X XML | The message (Mirth's `msg`). |

Returns the matched rule's `sending_org` object. Throws `senderLookup :: No mapping found!` when nothing matches, after putting `messageForReview` and `fingerprint` (and for CCDs, `senderCandidates`) in the channel map.

## Configuration it reads

`$g('org_match_rules')[channelId]` (an object, or a JSON string). Its `type` picks the path: `HL7v2` or `CCD`.

**HL7 v2 channel:**

```javascript
{
  "type": "HL7v2",
  "match_template": { "MSH-4.1": null, "PV1-3.1": null },
  "possible_matches": [
    { "match_criteria": { "MSH-4.1": "HOSPA", "PV1-3.1": "ONC" },
      "sending_org": { "sending_org_name": "Clinic C", "sending_org_id": "1234567893",
                       "facility_set_id": "1234567893", "filter": false, "lockdown": false } },
    { "match_criteria": { "MSH-4.1": "HOSPA", "PV1-3.1": null },
      "sending_org": { "sending_org_name": "Hospital A", "sending_org_id": "1234567893",
                       "facility_set_id": "1234567893", "filter": false, "lockdown": false } }
  ]
}
```

**CCD channel:**

```javascript
{
  "type": "CCD",
  "match_template": { "oid": null, "extension": null },
  "possible_matches": [
    { "match_criteria": { "oid": "2.16.840.1.113883.3.99999.1", "extension": "ONC" },
      "sending_org": { "sending_org_name": "Clinic C", "sending_org_id": "1234567893",
                       "facility_set_id": "1234567893", "filter": false, "lockdown": false } },
    { "match_criteria": { "oid": "2.16.840.1.113883.3.99999.1", "extension": null },
      "sending_org": { "sending_org_name": "Hospital A", "sending_org_id": "1234567893",
                       "facility_set_id": "1234567893", "filter": false, "lockdown": false } }
  ]
}
```

- `match_template` names the fields to compare. HL7 v2 fields available: `MSH-3.1`, `MSH-4.1`, `MSH-9.1`, `PID-3.5`, `PD1-3.3`, `PD1-4.1`, `PV1-3.1`, `PV1-3.4`, `PV1-7.1`, `EVN-5.9`. For CCDs, `oid` (the `<id>` root) and `extension`.
- `possible_matches` is tried in order; put specific rules before general ones.
- `null` in `match_criteria` is a wildcard. Comparison is case-insensitive.

## Where it looks in a CCD

Every `<id>` at these paths becomes a candidate, in this priority order. Candidates are tried one at a time against every rule, and the first candidate that matches any rule wins. The organization name beside each is kept for the review log only; it is never matched.

| Priority | `<id>` XPath | Name kept for review |
| --- | --- | --- |
| 1 | `/ClinicalDocument/componentOf/encompassingEncounter/location/healthCareFacility/id` | `.../healthCareFacility/location/name` |
| 2 | `/ClinicalDocument/custodian/assignedCustodian/representedCustodianOrganization/id` | `.../representedCustodianOrganization/name` |
| 3 | `/ClinicalDocument/author/assignedAuthor/representedOrganization/id` | `.../representedOrganization/name` |
| 4 | `/ClinicalDocument/componentOf/encompassingEncounter/location/healthCareFacility/serviceProviderOrganization/id` | `.../serviceProviderOrganization/name` |
| 5 | `/ClinicalDocument/recordTarget/patientRole/providerOrganization/id` | `.../providerOrganization/name` |

The code reads these with E4X's `*::` namespace wildcard, so the `urn:hl7-org:v3` namespace (or none) makes no difference. A document with several authors contributes every author's organization IDs at priority 3.

## Usage

```javascript
var sendingOrg = senderLookup(msg);
channelMap.put('sending_org', JSON.stringify(sendingOrg));
if (sendingOrg.filter === true) {
    destinationSet.removeAll();
}
```

## Examples

**HL7 v2:**

```
MSH|^~\&|EHR|HOSPA|...|ADT^A08|...
PV1|1|O|ONC^^^HOSPA
```

Fingerprint `{"MSH-4.1":"HOSPA","PV1-3.1":"ONC"}` matches the first rule and returns Clinic C's `sending_org`. With `PV1-3.1` of `ER` it falls through to the second rule, Hospital A.

**CCD** (header only):

```xml
<ClinicalDocument xmlns="urn:hl7-org:v3">
  <custodian><assignedCustodian><representedCustodianOrganization>
    <id root="2.16.840.1.113883.3.99999.1" extension="1"/>
    <name>Hospital A</name>
  </representedCustodianOrganization></assignedCustodian></custodian>
  <componentOf><encompassingEncounter><location><healthCareFacility>
    <id root="2.16.840.1.113883.3.99999.1" extension="ONC"/>
    <location><name>Hospital A Oncology</name></location>
  </healthCareFacility></location></encompassingEncounter></componentOf>
</ClinicalDocument>
```

The healthCareFacility ID comes first: `{"oid":"2.16.840.1.113883.3.99999.1","extension":"ONC"}` matches the first rule, Clinic C. Without the healthCareFacility, the custodian's `{"oid":"2.16.840.1.113883.3.99999.1","extension":"1"}` would be tried next and match the second rule, Hospital A.

When nothing matches, `senderCandidates` in the channel map lists every pair tried:

```json
[{"ccda_section":"componentOf.encompassingEncounter.location.healthCareFacility","name":"Hospital A Oncology","oid":"2.16.840.1.113883.3.99999.1","extension":"ONC"},
 {"ccda_section":"custodian.assignedCustodian.representedCustodianOrganization","name":"Hospital A","oid":"2.16.840.1.113883.3.99999.1","extension":"1"}]
```

## Gotchas

- The code has one hard-coded exception (example channel ID and OID): on that CCD channel, a document whose only usable ID is the hospital's organization-level OID with extension `1` is attributed to the hospital itself. Replace or remove it for your own use.
- Blank `<id/>` elements (empty or `nullFlavor`) identify nothing and are skipped by that exception.
- Uses ES6 (`Array.includes`, `filter` with an arrow function), which needs a Rhino with ES6 support.
