# ORUtoMDM

The reverse of [MDMtoORU](MDMtoORU.md): some EMRs file textual reports only as documents, so a transcription or radiology report that arrives as an ORU^R01 must be delivered as an MDM^T02. This template keeps MSH, PID and PV1, removes ORC and OBR, builds a TXA segment from the OBR, and keeps only the text-type OBX segments, renumbered.

## Signature

```javascript
ORUtoMDM(msg)
```

| Parameter | Type | Description |
| --- | --- | --- |
| `msg` | E4X XML | The parsed ORU message. |

Returns a new E4X message. Assign it back:

```javascript
msg = ORUtoMDM(msg);
```

## OBR to TXA mapping

| TXA | From |
| --- | --- |
| TXA-2 document type | OBR-4 (whole field), else `NOTE` |
| TXA-3 | `TX` |
| TXA-4, TXA-6 activity / origination time | OBR-7, else now |
| TXA-5 primary activity provider | OBR-16 (whole composite) |
| TXA-7 transcription time | OBR-22 |
| TXA-12 unique document number | OBR-3, else MSH-10, else now |
| TXA-15 filler order number | OBR-3 |
| TXA-17 completion status | OBR-25 mapped: P to DO, F to AU, C to AU, X to OB, I to DI, R to DO, other to AU |
| TXA-19 availability | `AV` |

## Example

Before:

```
MSH|^~\&|RIS|HOSPA|||20260115103000||ORU^R01|MSG0002|P|2.3
PID|1||123456^^^HOSPA^MR||MCTESTFACE^TESTY||20030201|F
PV1|1|O
ORC|RE|ORD300|20001
OBR|1|ORD300|20001|XR100^CHEST 2 VIEWS|||20260115090000|||||||||1234567893^SMITH^JOHN||||||20260115100000|||F
OBX|1|TX|XR100^CHEST 2 VIEWS||No acute cardiopulmonary process.||||||F
OBX|2|NM|XR100^DOSE||1.2|mGy|||||F
```

After:

```
MSH|^~\&|RIS|HOSPA|||20260115103000||MDM^T02|MSG0002|P|2.3
PID|1||123456^^^HOSPA^MR||MCTESTFACE^TESTY||20030201|F
PV1|1|O
TXA|1|XR100^CHEST 2 VIEWS|TX|20260115090000|1234567893^SMITH^JOHN|20260115090000|20260115100000|||||20001|||20001||AU||AV|
OBX|1|TX|XR100^CHEST 2 VIEWS||No acute cardiopulmonary process.||||||F
```

The numeric OBX is dropped: only TX, FT, ST and untyped OBX segments are kept. If none are left, a single `OBX|1|TX|||No report text available|||||||F` is added.

## Dependencies

Logs its changes with one call to [addToChangelog](addToChangelog.md), caller `ORUtoMDM`: `-MSH-9 ORU^R01`, `+MSH-9 MDM^T02`, `-ORC`, `-OBR` and `+TXA`.

## Gotchas

- Segments are built as pipe-delimited strings and the whole message is parsed back to XML at the end, so only MSH, PID, PV1, TXA and OBX survive. Any other segment (NTE, ZXX, and so on) is dropped.
- A PV1 that is missing or empty is replaced with `PV1|1|O`.
- MSH-9 becomes `MDM^T02` without a message structure component.
