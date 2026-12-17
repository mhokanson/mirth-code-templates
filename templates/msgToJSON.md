# msgToJSON

The last step before a message is stored is to package it with everything learned about it on the way: who sent it, which patient identifiers it carries, and what was changed. This template serializes the message (HL7 v2 or CCD) back to text, picks a storage hint from the message type and the sender's lockdown flag, assembles a JSON payload, checks that every required property is present and non-empty, and writes it out as pure ASCII so no charset along the way can corrupt it.

## Signature

```javascript
msgToJSON(msg_obj)
```

| Parameter | Type | Description |
| --- | --- | --- |
| `msg_obj` | E4X XML | The message (Mirth's `msg`). |

Returns nothing. Outputs go to the channel map:

| Key | Contents |
| --- | --- |
| `msg_json` | The JSON payload, ASCII only. |
| `msg_store_hint` | `ADT`, `ADT_Lockdown`, `CCD` or `CCD_Lockdown`. |
| `stringified_msg` | The message as text, with `\n` segment separators. |

## What it reads

| Source | Contents |
| --- | --- |
| `$g('org_match_rules')[channelId].type` | `"HL7v2"` or `"CCD"`. |
| `$c('sending_org')` | JSON string of the sender, as returned by [senderLookup](senderLookup.md): `sending_org_name`, `sending_org_id`, `facility_set_id`, `lockdown`. |
| `$c('patient_ids')` | The array from [getPatientIDs](getPatientIDs.md). |
| `$c('msg_changelog')` | JSON string of the changelog array built by [addToChangelog](addToChangelog.md). |

## Usage

At the end of the source transformer, after the sender and patient IDs are known:

```javascript
channelMap.put('sending_org', JSON.stringify(senderLookup(msg)));
channelMap.put('patient_ids', getPatientIDs(msg));
msgToJSON(msg);
// a destination then sends ${msg_json}
```

## Example output

```json
{"metadata":{"msg_type":"HL7v2","msg_store_hint":"ADT","sending_org":{"sending_org_name":"Hospital A","sending_org_id":"1234567893","facility_set_id":"1234567893","lockdown":false}},"msg":"MSH|^~\\&|EHR|HOSPA|...\nPID|1||123456^^^HOSPA^MR||MCTESTFACE-MU\u00d1OZ^TESTY||20030201|F\n","msg_changelog":[],"patient_ids":[{"value":"123456","assigning_authority":"1234567893","type":"MRN"}]}
```

Note the `\u00d1`: the patient name contained an N with a tilde, and it travels as an escape.

## Gotchas

- Every character above U+007F becomes a `\uXXXX` escape. The TCP sender, the receiving TCP listener and the database connection each use their own server's default charset; ASCII reads the same in all of them. The receiving side unescapes before writing (the original used MySQL's `JSON_UNQUOTE`). Characters above U+FFFF become a surrogate pair of escapes, which is still valid JSON.
- Validation throws a `java.lang.Exception` naming the first missing or empty property, for example `msgToJSON :: expected non-empty string at payload.metadata.sending_org.facility_set_id`.
- `lockdown` may be the boolean `true` or the string `"true"`.
- Uses an arrow function and `Array.prototype.find`, which need a Rhino with ES6 support (recent Mirth versions).
