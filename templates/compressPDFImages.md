# compressPDFImages

Scanned reports often arrive as PDFs embedded in an ORU, and a few of them are far larger than a downstream system will accept. This template recompresses the images inside one PDF, choosing a method per image: lossless CCITT Group 4 for black-and-white scans, JPEG for 8-bit gray and color, with optional gray conversion and DPI capping on whole-page scans. If the result is not smaller, or does not reload with the same page count, the original comes back untouched.

## Signature

```javascript
compressPDFImages(pdfBytes, options)
```

| Parameter | Type | Description |
| --- | --- | --- |
| `pdfBytes` | Java `byte[]` | The PDF. |
| `options` | Object, optional | `jpegQuality` (0-1, default 0.8), `maxDpi` (default 200, 0 turns it off), `grayTolerance` (default 24, 0 turns it off), `photoMaxSide` (default 0, off), `photoMinBytes` (default 500000). |

Returns an object:

| Field | Meaning |
| --- | --- |
| `bytes` | The compressed PDF, or `pdfBytes` itself if nothing was gained or something failed. |
| `changed` | `true` if `bytes` is the compressed PDF. |
| `before`, `after`, `pages` | Sizes in bytes and page count. |
| `methods`, `saved` | Count and bytes saved per method (`ccitt_g4`, `jpeg_masked`, `jpeg_rgb`, `jpeg_gray`, `jpeg_icc`, `to_gray`, `dpi_capped`, `photo_scaled`). |
| `skipped` | Count per reason an image was left alone. |
| `summary` | One line suitable for putting on the message. |
| `error` | `""`, or what went wrong. |

It never throws.

## Usage

In a transformer step, for each OBX that carries a base64 PDF (ED type, data in OBX-5.5):

```javascript
var reports = [], errors = [];
for (var i = 0; i < msg['OBX'].length(); i++) {
    var obx = msg['OBX'][i];
    if (obx['OBX.2']['OBX.2.1'].toString() !== 'ED') { continue; }
    var b64In = obx['OBX.5']['OBX.5.5'].toString();
    var r = compressPDFImages(FileUtil.decode(b64In), {});
    reports.push('OBX[' + i + ']: ' + r.summary);
    if (r.error) errors.push('OBX[' + i + ']: ' + r.error);
    if (r.changed) obx['OBX.5']['OBX.5.5'] = String(java.util.Base64.getEncoder().encodeToString(r.bytes));
}
channelMap.put('compression_report', reports.join('\n'));
channelMap.put('compression_errors', errors.join('\n'));
```

The example decodes with Mirth's `FileUtil.decode`, but encodes with `java.util.Base64`: `FileUtil.encode` wraps its output every 76 characters, and a line break inside OBX-5 breaks the HL7 segment.


A typical summary line:

```
3 pages, 7340032 -> 912384 bytes; ccitt_g4 2, jpeg_rgb 1, to_gray 1; skipped: already jpeg 1
```

## Gotchas

- Written for Mirth 3.12 with PDFBox 2.0.x, which ships with the Document Writer extension. Check which PDFBox version your engine bundles before using it elsewhere.
- Image work uses only public `java.awt` classes. On newer Java, Rhino cannot call methods on internal classes such as the `Graphics2D` that `createGraphics()` returns, which is why scaling and gray conversion go through `AffineTransformOp` and `BandCombineOp`.
- Scaling works on the raster, bilinear. Scaling the `BufferedImage` instead treats `TYPE_BYTE_GRAY` as linear light and lightens text; bicubic overshoots on sharp edges.
- Existing JPEGs are left alone unless `photoMaxSide` is set. Downscaling clinical photographs is a clinical decision, so it is off by default.
- Gray conversion and DPI capping apply only to images whose shape matches the page (within 2%), that is, whole-page scans.
- Encrypted PDFs, CCITT, JBIG2, JPX, color palettes, color-key masks and `/Decode` arrays are skipped and counted in `skipped`.
- Base64 decoding uses the MIME decoder because senders sometimes wrap base64 lines. Encoding uses the plain encoder: line breaks would break the HL7 segment.
