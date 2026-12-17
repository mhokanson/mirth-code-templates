# MDMtoORU

Many EMRs accept textual reports only as ORU^R01 results, while hospitals often send transcriptions (discharge summaries, operative notes, radiology reads) as MDM^T02 documents. This template converts an MDM^T02 into an ORU^R01 in place: it changes the message type, drops the ZPD segment, rebuilds the TXA segment as an OBR, and retypes the document body OBX segments from TX to ST.

## Signature

```javascript
MDMtoORU(serializedMessage)
```

| Parameter | Type | Description |
| --- | --- | --- |
| `serializedMessage` | E4X XML | The parsed message (Mirth's `msg`). Despite the name, it must be the parsed E4X object; a string throws at the first line. |

Returns the same object, converted. A message with no TXA is returned unchanged.

## TXA to OBR mapping

| OBR | From |
| --- | --- |
| OBR-1 | `1` |
| OBR-2 | TXA-14, else TXA-12 |
| OBR-3 | TXA-15, else TXA-12 |
| OBR-4.1, 4.2 | TXA-2.1, 2.2 |
| OBR-4.3 | the original MSH-3 |
| OBR-7 | TXA-4 |
| OBR-16, OBR-28 | TXA-23, component by component |
| OBR-25 | TXA-17 |

## Usage

```javascript
MDMtoORU(msg);
```

## Example

Before:

```
MSH|^~\&|EHRTRANS|HOSPA|||20260115103000||MDM^T02^MDM_T02|MSG0001|P|2.3
PID|1||123456^^^HOSPA^MR||MCTESTFACE^TESTY||20030201|F
PV1|1|O|CLINIC^^^HOSPA
TXA|1|DS^Discharge Summary^&TRANS|TX|20260115090000||||||||DOC20001||ORD300|ORD200||AU||||||1234567893^SMITH^JOHN
OBX|1|TX|DS^Discharge Summary||Patient seen for follow-up.||||||F
OBX|2|TX|DS^Discharge Summary||No acute findings.||||||F
```

After:

```
MSH|^~\&|EHRTRANS|HOSPA|||20260115103000||ORU^R01|MSG0001|P|2.3
PID|1||123456^^^HOSPA^MR||MCTESTFACE^TESTY||20030201|F
PV1|1|O|CLINIC^^^HOSPA
OBR|1|ORD300|ORD200|DS^Discharge Summary^EHRTRANS|||20260115090000|||||||||1234567893^SMITH^JOHN|||||||||AU|||1234567893^SMITH^JOHN
OBX|1|ST|DS^Discharge Summary||Patient seen for follow-up.||||||F
OBX|2|ST|DS^Discharge Summary||No acute findings.||||||F
```

## Dependencies

Logs its changes with one call to [addToChangelog](addToChangelog.md), caller `MDMtoORU`: `-MSH-9 MDM^T02`, `+MSH-9 ORU^R01`, `-ZPD` when present, `-TXA` and `+OBR`.

## Gotchas

- OBR-4.3 is the original MSH-3, read before anything changes it, not TXA-2.3.
- OBR fields must be created in ascending order. Mirth serializes a segment in document order, not by field number, so building OBR-25 before OBR-16 puts the result status where the ordering provider belongs.
- `txa += newOBR` does not produce a sibling; the code uses `insertChildAfter`.
- It does not add a patient demographics OBX. That is an annotation configured per EMR and added elsewhere.
- TXA-14/TXA-12 and TXA-4/TXA-6 carried the same values in every sample seen, so the choice within each pair is unverified.
