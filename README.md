# Mirth Connect Code Templates

These templates were written by Mike Hokanson as an interface engineer at Reliance eHealth Collaborative, a health information exchange in Oregon, and are published with permission. A Mirth Connect code template is a named piece of JavaScript (Rhino, with E4X for XML) that the engine makes available to channel scripts, filters and transformers, so logic used by many channels lives in one place. Each template here solves a problem that came up while moving HL7 v2 results and C-CDA documents between hospitals, labs, clinics and EHRs.

## Templates

| Template | What it does |
| --- | --- |
| [addToChangelog](templates/addToChangelog.md) | Records what a script changed in a message as compact `git diff`-style lines, with the step that changed it. |
| [compressPDFImages](templates/compressPDFImages.md) | Recompresses the images inside a PDF (CCITT G4 for black-and-white, JPEG for the rest) so large embedded documents fit a size limit. |
| [getPatientIDs](templates/getPatientIDs.md) | Pulls every patient identifier from an HL7 v2 message or CCD, attributes each to an assigning authority by rule, and cleans out junk SSNs and duplicates. |
| [holdOrRelease](templates/holdOrRelease.md) | Delayed delivery: holds a result in Mirth's own queue for a set time and lets a newer copy of the same result replace it. |
| [MDMtoORU](templates/MDMtoORU.md) | Converts an MDM^T02 transcription into an ORU^R01 result, rebuilding the TXA segment as an OBR. |
| [msgToJSON](templates/msgToJSON.md) | Wraps a message, its sender, its patient IDs and its changelog into a validated, ASCII-safe JSON payload for storage. |
| [multiOBXtoNTE](templates/multiOBXtoNTE.md) | Folds an order's text OBX segments into NTE notes under the first OBX, the way many EMRs want textual reports. |
| [ORUtoMDM](templates/ORUtoMDM.md) | Converts a textual ORU^R01 result into an MDM^T02 document, building a TXA segment from the OBR. |
| [reportPDF](templates/reportPDF.md) | Renders a result as a PDF from a small HTML template language, entirely inside Mirth, and returns it as one line of base64. |
| [senderLookup](templates/senderLookup.md) | Identifies the sending organization of an HL7 v2 message or CCD by matching message fields against configured rules. |
| [validateCCD](templates/validateCCD.md) | Checks a CDA/CCD/C-CDA document for baseline conformance, throwing on errors and returning warnings. |

Each template's `.md` file covers the function signature, a usage example, a before/after message where it helps, and the gotchas.

## Examples

The [examples](examples/README.md) folder holds patterns rather than templates: a destination's settings and scripts as they would sit in a channel. They are simplified illustrations to read and adapt, not drop-in code.

| Example | What it shows |
| --- | --- |
| [delayed-delivery](examples/delayed-delivery/README.md) | A destination that uses [holdOrRelease](templates/holdOrRelease.md) to hold each result so a newer copy can replace it |
| [wait-for-it](examples/wait-for-it/README.md) | Mirth's queue as a timer: retry until a related record exists, then send it |
| [errors-and-audit](examples/errors-and-audit/README.md) | Settings that fail loud, errors written onto the message, and one audit entry per delivery |

## Using these

The code runs on Mirth Connect and on Open Integration Engine (OIE), its open-source continuation. To add a template:

1. In the Administrator, go to **Channels**, then **Edit Code Templates**.
2. Select a library (or create one with **New Library**), then click **New Code Template**.
3. Give it the template's name, set its type to **Function**, and paste the contents of the `.js` file.
4. Under **Context**, choose where it may be called. Most of these belong in the transformer and filter contexts; `holdOrRelease` must also be available to a JavaScript Writer destination.
5. Make sure the library is linked to the channels that will call it, then save and redeploy those channels.

Some templates depend on other pieces: a global map of matching rules (`getPatientIDs`, `senderLookup`, `msgToJSON`), [addToChangelog](templates/addToChangelog.md) (`MDMtoORU`, `ORUtoMDM`), or Java libraries shipped with Mirth's document extensions (`compressPDFImages`, `reportPDF`). Each `.md` file says what it needs.

## About the examples

All organization names (Hospital A, Clinic C, Lab D and so on), channel IDs, OIDs, identifiers and patient data in this repository are fictional. The logic is real; the data is not.

More about the author: [hokanson.dev](https://hokanson.dev)

Released under the [MIT License](LICENSE).
