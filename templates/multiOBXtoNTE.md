# multiOBXtoNTE

Some EMRs display a textual report well only when it arrives as notes (NTE) under a single observation, not as a run of OBX segments. This template does that conversion for every order in the message: each order keeps its first converted OBX, with OBX-5 emptied, and the text of every converted OBX in the order becomes NTE segments beneath it, in order. It mirrors the Novo Grid's EMR_ConvertOBXtoNTE setting combined with EMR_SplitNTERepetitions.

## Signature

```javascript
multiOBXtoNTE(textOnly)
```

| Parameter | Description |
| --- | --- |
| `textOnly` | `false`: every OBX is converted. `true`: only OBX segments of type ST or TX are converted; any other type (for example an ED holding a PDF) stays an OBX where it was. |

Works on the global `msg` in place. Returns nothing.

## Usage

In a destination transformer, for result types the receiving EMR wants as notes:

```javascript
var resultType = String($c('resultType'));
if (['Pathology', 'Radiology', 'Transcription'].indexOf(resultType) !== -1) {
    multiOBXtoNTE(false);
    // then renumber OBX-1 and NTE-1 set IDs
}
```

## Example

Before:

```
OBR|1||20001|LAB12345^RESPIRATORY PANEL|||20260115090000
OBX|1|TX|LAB12345^...||~INFLUENZA A BY PCR (LAB)~  Negative||Negative||||F
OBX|2|TX|LAB12345^...||~INFLUENZA B BY PCR (LAB)~  Negative||Negative||||F
```

After (set IDs shown renumbered):

```
OBR|1||20001|LAB12345^RESPIRATORY PANEL|||20260115090000
OBX|1|TX|LAB12345^...||||Negative||||F
NTE|1
NTE|2||INFLUENZA A BY PCR (LAB)
NTE|3||  Negative
NTE|4
NTE|5||INFLUENZA B BY PCR (LAB)
NTE|6||  Negative
```

Each `~` repetition in OBX-5 becomes a note of its own, and an empty repetition becomes an NTE with nothing after its set ID.

## Gotchas

- Set IDs are left as `0`; the caller renumbers them afterwards.
- The first OBX keeps everything else it carried (reference range, abnormal flag, status, performing lab). The later converted OBX segments are removed along with whatever they carried.
- Notes between the OBR and the first OBX are order comments and stay where they are.
- An MDM transcription must be converted to ORU first (see [MDMtoORU](MDMtoORU.md)).
- With `textOnly = true` the report text becomes notes and a non-text OBX (such as an ED-type PDF) is delivered after them. The Grid expression this mirrors also had a condition on the length of OBX-6 that could not be confirmed from samples, and it is not implemented.
- The behavior for a numeric OBX with `textOnly = false` was not observed in source data.
