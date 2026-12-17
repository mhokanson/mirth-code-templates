# getPatientIDs

A message can carry several patient identifiers (MRNs from different systems, an enterprise ID, sometimes an SSN), and their assigning-authority fields are often blank or inconsistent. This template extracts every identifier from an HL7 v2 message or a CCD, attributes each one to an assigning authority by testing it against per-channel rules, then cleans up: SSN-shaped values become SSA identifiers, junk SSNs are dropped, a vendor's composite IDs are split, and duplicates and unattributed IDs are removed.

## Signature

```javascript
getPatientIDs(serialized_msg)
```

| Parameter | Type | Description |
| --- | --- | --- |
| `serialized_msg` | E4X XML | The message (Mirth's `msg`). |

Returns an array of `{ value, assigning_authority, type }`. The full records, including where each ID was found (`match_fields`), are also put in `channelMap` as `raw_patient_ids`.

## Configuration it reads

`$g('org_match_rules')[channelId]`, a per-channel rules object in the global map. The parts this template uses:

```javascript
{
  "type": "HL7v2",                              // or "CCD"
  "patient_ids": {
    "fields_to_search": ["PID-2", "PID-3"],     // HL7v2 only
    "source_mappings": [
      { "match_criteria": { "MSH-4": "HOSPA", "type_code": "MR", "authority": null },
        "assigning_authority": "1234567893", "type": "MRN" },
      { "match_criteria": { "root": "2.16.840.1.113883.3.99999.1" },
        "assigning_authority": "1234567893", "type": "MRN" }
    ]
  }
}
```

A `null` in `match_criteria` is a wildcard. Comparison is case-insensitive. HL7 v2 match fields are `MSH-4`, `authority` (CX-4, subcomponents joined with `&`), `type_code` (CX-5) and `message_location`; CCD match fields are `root` and `message_location`.

## Usage

```javascript
var patientIds = getPatientIDs(msg);
channelMap.put('patient_ids', patientIds);
```

## Example

```
MSH|^~\&|EHR|HOSPA|...
PID|1||123456^^^HOSPA^MR~123-45-6780^^^^SS||MCTESTFACE^TESTY||20030201|F
```

with the first rule above gives:

```javascript
[
  { value: "123456", assigning_authority: "1234567893", type: "MRN" },
  { value: "123-45-6780", assigning_authority: "SSA" }
]
```

The SSN is attributed to SSA by its shape, even though no rule matched it. A value such as `000-00-0000` or `123-45-6789` would have been dropped as junk.

## Gotchas

- One PID segment per message is assumed, and the order of PID-3 repetitions is not significant.
- The Athena cleanup applies only on the channels whose IDs are listed in the code (example IDs here: replace them with yours). It splits values like `a-123.E-456.P-789` into a practice-scoped MRN and a vendor-scoped MRN, and throws on a practice number it does not recognize.
- Only the last unmatched ID is kept in `channelMap` as `missing_authority_details`.
- The code mixes in some ES6 (`Array.includes`, `find`, arrow functions) that works on the Rhino versions shipped with recent Mirth. On older engines, replace them.
