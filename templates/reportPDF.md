# reportPDF

Some receivers want every result as a PDF, even when the source sent only HL7 text. This template fills an HTML page with the report and renders it to PDF inside Mirth, using the Flying Saucer and iText libraries that ship with Mirth's document extension, and returns the PDF as one line of base64, ready for an ED-type OBX. Pages are written in a small, strict Mustache-like template language, so a new layout needs no new code.

## Signature

```javascript
reportPDF(template, values)
```

Both arguments are optional.

| Call | Result |
| --- | --- |
| `reportPDF()` | The message, on the default page. |
| `reportPDF("clinicC", values)` | A page kept in the template, with the caller's values. |
| `reportPDF($gc('reportTemplate'))` | The message, on the caller's own page. |
| `reportPDF(undefined, values)` | The default page, with the caller's values. |

`template`, after trimming:

| Value | Meaning |
| --- | --- |
| left out, `undefined` or `""` | `"default"` |
| starts with `<` | A page of your own: well-formed XHTML, every tag closed. |
| anything else | The name of a page kept in the template (`default`, `clinicC`). An unknown name throws, listing the names. |
| `null` | Throws: it is what a misspelled `$gc` name gives. |

`values`: left out, they are read from `msg`; if the message already carries a document (an ED observation), that document's base64 is returned instead of a new page. Given, `msg` is not read. `null` throws.

## Template language

| Marker | Meaning |
| --- | --- |
| `{{name}}` | One value, HTML-escaped. From the message: `patientName birthDate age sex medicalRecordNumber accountNumber patientType location title accession reportStatus orderingProvider observationTime generated`. |
| `{{#obx}}...{{/obx}}` | Each observation: `label value units range flag status abnormal`, with `{{#lines}}` (its value's lines) and `{{#notes}}` (lines of the NTEs that follow it). |
| `{{#orders}}...{{/orders}}` | Each ORC/OBR pair: `title accession reportStatus orderingProvider observationTime`, with `{{#notes}}` and `{{#obx}}`. |
| `{{#notes}}` | Outside those, the lines of every note that follows no observation. |
| `{{text}}` | Inside `{{#lines}}` and `{{#notes}}`. |
| `{{abnormal}}` | `"abnormal"` when the flag is neither blank nor N: use it as a CSS class. |
| `{{shade}}` | `"alt"` on every other item, the first included: use it to stripe rows. |

The `clinicC` page also prints `{{collectionTime}}`, `{{interpretingProvider}}` and `{{labShade}}`, which are not read from the message, so its caller always gives the values.

## Usage

Build a PDF from the message and add it as an ED observation:

```javascript
var pdf = reportPDF();

var newOBX = createSegment('OBX');
newOBX['OBX.1']['OBX.1.1'] = msg['OBX'].length() + 1;
newOBX['OBX.2']['OBX.2.1'] = 'ED';
newOBX['OBX.5']['OBX.5.2'] = 'AP';
newOBX['OBX.5']['OBX.5.3'] = 'PDF';
newOBX['OBX.5']['OBX.5.4'] = 'Base64';
newOBX['OBX.5']['OBX.5.5'] = pdf;

msg.appendChild(newOBX);
```

Call `createSegment` with the name only: given a message as well, it writes to index 0 and replaces the first OBX instead of adding one.

A results table of your own:

```javascript
var page = '<html><body>' +
    '<h2>{{patientName}} ({{medicalRecordNumber}})</h2>' +
    '{{#orders}}<h3>{{title}}</h3><table>' +
    '{{#obx}}<tr class="{{shade}}"><td>{{label}}</td><td class="{{abnormal}}">{{value}} {{units}}</td><td>{{range}}</td></tr>{{/obx}}' +
    '</table>{{/orders}}</body></html>';
var pdf = reportPDF(page);
```

Your own values:

```javascript
var pdf = reportPDF('<html><body><p>{{title}}</p>{{#obx}}<p>{{label}}: {{value}}</p>{{/obx}}</body></html>', {
    title: 'Lipid Panel',
    obx: [{ label: 'LDL', value: '96', units: 'mg/dL', range: '<100', flag: '', status: 'F', abnormal: '', lines: [], notes: [] }]
});
```

## Example

For `PID|1||123456^^^HOSPA^MR||MCTESTFACE^TESTY^Q||20030201|F` and a transcription, the default page header reads:

```
Patient Name: MCTESTFACE, TESTY Q    DOB: 02/01/2003, Age: 23 Y, Sex: F
Med Rec #: 123456                    Account #:
Accession #:                         Report Status: Authenticated
Ordering Provider:                   Observation Time: Jan 15, 2026
Patient Type: O, Location:
Test: OP NOTE
```

## Gotchas

- **Logo.** `LOGO_DATA_URI` at the top of the function is a placeholder (a transparent 1x1 PNG). Replace it with your own logo as a `data:image/png;base64,...` or `data:image/jpeg;base64,...` URI. The default page draws it at 212 by 39 points. The address block next to it is sample text to replace as well.
- Fails loudly: an unknown, empty-valued, malformed or unclosed placeholder or section throws, even inside a section that happens to be empty this time.
- Every value is escaped, so report text such as `<5 mm` or `R&D` cannot break the page. Do not escape values yourself.
- Flying Saucer 9.0.1 ignores `data:` URIs, so the template supplies a user agent that decodes them in memory.
- The renderer drops leading spaces and gives empty lines no height, so leading spaces become no-break spaces and an empty line becomes a single no-break space.
- HL7 escapes (`\T\`, `\R\`, `\S\`, `\F\`, `\E\`, `\.br\`) are written out as the characters they stand for.
- The base64 comes from `java.util.Base64`, not `FileUtil.encode`, which inserts line breaks every 76 characters and would break the HL7 segment.
- Uses the global `msg` when `values` is left out.
- The header repeats on every page because it is the head of a table with `-fs-table-paginate: paginate`.
