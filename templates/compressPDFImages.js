/**
	Recompresses the images in one PDF so that large contributed documents (ORUs with embedded
	PDFs over the HIE's clinical data repository's limit of about 5 MiB) fit. Shared by every channel that carries PDFs;
	the caller decodes and re-encodes the base64 and puts the summary on the message.

	Per image, in this order (the first rule that applies decides):
	  1-bit black-and-white Flate (DeviceGray, or Indexed with a black and white palette)
	                         -> CCITT Group 4. Lossless.
	  8-bit with a soft mask or stencil mask -> the base image as JPEG; the mask is kept as it was.
	  8-bit DeviceRGB, DeviceGray or ICCBased (1 or 3 components) -> JPEG (ICCBased by component
	                         count; the profile is dropped). On whole-page scans only, first:
	                         near-gray colour -> gray, and anything over maxDpi -> scaled to maxDpi.
	  Existing JPEGs        -> left alone, unless photoMaxSide is set (OFF by default; it needs
	                         clinical sign-off): then large ones are scaled to that long side.
	Anything else (CCITT, JBIG2, JPX, colour palettes, colour-key masks, /Decode arrays, other colour
	spaces) is left alone. A new image is used only if it is smaller. The output must reload with the
	same page count, and must be smaller than the input, or the input is returned unchanged.

	Mirth 3.12, PDFBox 2.0.x from the Document Writer extension. Image work uses only public
	java.awt classes (AffineTransformOp, BandCombineOp): Rhino on newer Java can't call methods on
	internal classes such as the Graphics2D that createGraphics() returns. Scaling works on the raw
	samples (AffineTransformOp on the raster, bilinear): scaling the BufferedImage instead treats
	TYPE_BYTE_GRAY as linear light and lightens the text, and bicubic overshoots on sharp edges.

	@param {byte[]} pdfBytes - the PDF (a Java byte array)
	@param {Object} options - all optional:
	    jpegQuality   0-1, default 0.8 (as Lab D's step)
	    maxDpi        default 200; 0 turns the DPI cap off
	    grayTolerance default 24 (0-255 channel spread still called gray); 0 turns it off
	    photoMaxSide  default 0 (off); e.g. 1600 to scale large existing JPEGs
	    photoMinBytes default 500000; only JPEGs at least this big count as photos
	@return {Object} {
	    bytes:   byte[], the compressed PDF, or pdfBytes itself if nothing was gained or it failed,
	    changed: true if bytes is the compressed PDF,
	    before, after: sizes in bytes, pages: page count,
	    methods: counts per method (ccitt_g4, jpeg_masked, jpeg_rgb, jpeg_gray, jpeg_icc, to_gray,
	             dpi_capped, photo_scaled), saved: bytes saved per method,
	    skipped: counts per reason, summary: one line for the message, error: "" or what went wrong }
	It never throws: on any failure the original PDF comes back with error set.

	A caller (as Lab D's "Compress PDF images" step would be), per ED OBX:
	    var r = compressPDFImages(FileUtil.decode(b64In), {});
	    reports.push('OBX[' + i + ']: ' + r.summary);
	    if (r.error) errors.push('OBX[' + i + ']: ' + r.error);
	    if (r.changed) obx['OBX.5'][dataComponent] = String(java.util.Base64.getEncoder().encodeToString(r.bytes));
	  (Not FileUtil.encode on the way out: it wraps the base64 every 76 characters,
	  which breaks the HL7 segment.)
	  then channelMap.put('compression_report', ...) and channelMap.put('compression_errors', ...).
*/
function compressPDFImages(pdfBytes, options) {
	var opts = options || {};
	var quality = opts.jpegQuality != null ? opts.jpegQuality : 0.8;
	var maxDpi = opts.maxDpi != null ? opts.maxDpi : 200;
	var grayTolerance = opts.grayTolerance != null ? opts.grayTolerance : 24;
	var photoMaxSide = opts.photoMaxSide || 0;
	var photoMinBytes = opts.photoMinBytes != null ? opts.photoMinBytes : 500000;

	var pdfbox = Packages.org.apache.pdfbox;
	var COSName = pdfbox.cos.COSName;
	var BufferedImage = java.awt.image.BufferedImage;
	var result = { bytes: pdfBytes, changed: false, before: pdfBytes.length, after: pdfBytes.length, pages: 0,
		methods: {}, saved: {}, skipped: {}, summary: "", error: "" };
	var doc = null;
	var replaced = new java.util.IdentityHashMap();   // original COSStream -> replacement image
	var handled = new java.util.IdentityHashMap();    // each image is tried once, however often it's used

	// Walks a resource dictionary, recursing into form XObjects (images can be nested in forms to
	// any depth, which is why this is a function). pageW/pageH are the page size in points.
	function walk(resources, pageW, pageH, depth) {
		if (resources == null || depth > 10) return;
		var names = [];
		var it = resources.getXObjectNames().iterator();
		while (it.hasNext()) names.push(it.next());

		for (var k = 0; k < names.length; k++) {
			var xo;
			try { xo = resources.getXObject(names[k]); } catch (e) { result.skipped["unreadable"] = (result.skipped["unreadable"] || 0) + 1; continue; }
			if (xo instanceof pdfbox.pdmodel.graphics.form.PDFormXObject) {
				walk(xo.getResources(), pageW, pageH, depth + 1);
				continue;
			}
			if (!(xo instanceof pdfbox.pdmodel.graphics.image.PDImageXObject)) continue;

			var cos = xo.getCOSObject();
			if (handled.containsKey(cos)) {
				if (replaced.containsKey(cos)) resources.put(names[k], replaced.get(cos));
				continue;
			}
			handled.put(cos, true);

			var method = "", reason = "", candidate = null, extra = [];
			try {
				var suffix = String(xo.getSuffix());
				var w = xo.getWidth(), h = xo.getHeight();
				var bpc = xo.getBitsPerComponent();
				var cs = xo.isStencil() ? null : xo.getColorSpace();
				var csName = cs == null ? "" : String(cs.getName());
				var maskItem = cos.getDictionaryObject(COSName.MASK);
				var hasSMask = cos.containsKey(COSName.SMASK);
				var masked = hasSMask || maskItem instanceof pdfbox.cos.COSStream;

				// Whole page: the image's shape matches the page's (2%), in either orientation. Its
				// effective DPI is then its pixels over the page's inches. A small image with a page's
				// shape gets a DPI that's too low, so it is downscaled less, never more.
				var ratio = w / h, pageRatio = pageW / pageH;
				var wholePage = Math.abs(ratio - pageRatio) / pageRatio <= 0.02 || Math.abs(ratio - 1 / pageRatio) * pageRatio <= 0.02;
				var dpi = !wholePage ? 0 : Math.max(w, h) / (Math.max(pageW, pageH) / 72);

				if (xo.isStencil()) {
					reason = "stencil";
				} else if (suffix == "jpg") {
					if (photoMaxSide > 0 && Math.max(w, h) > photoMaxSide && cos.getLength() >= photoMinBytes && !masked) {
						var s = photoMaxSide / Math.max(w, h);
						var photo = xo.getImage();
						photo = new BufferedImage(photo.getColorModel(), new java.awt.image.AffineTransformOp(
							java.awt.geom.AffineTransform.getScaleInstance(s, s), java.awt.image.AffineTransformOp.TYPE_BILINEAR)
							.filter(photo.getRaster(), null), photo.isAlphaPremultiplied(), null);
						candidate = pdfbox.pdmodel.graphics.image.JPEGFactory.createFromImage(doc, photo, quality);
						method = "photo_scaled";
					} else {
						reason = "already jpeg";
					}
				} else if (suffix != "png") {
					reason = "already " + suffix;             // tiff (CCITT), jb2, jpx
				} else if (cos.containsKey(COSName.DECODE)) {
					reason = "decode array";
				} else if (bpc == 1) {
					// Black and white only: DeviceGray, or a 2-entry palette of black and white
					var bw = false;
					if (masked) {
						reason = "1-bit with mask";
					} else if (csName == "DeviceGray") {
						bw = true;
					} else if (csName == "Indexed") {
						var lookup = cs.getCOSObject().getObject(3);
						var lb = lookup instanceof pdfbox.cos.COSString ? lookup.getBytes()
							: lookup instanceof pdfbox.cos.COSStream ? org.apache.commons.io.IOUtils.toByteArray(lookup.createInputStream()) : null;
						var base = cs.getCOSObject().getObject(1);
						var n = base instanceof pdfbox.cos.COSName && String(base.getName()) == "DeviceGray" ? 1 : 3;
						if (lb != null && lb.length >= 2 * n) {
							var first = [], second = [];
							for (var b = 0; b < n; b++) { first.push(lb[b] & 255); second.push(lb[n + b] & 255); }
							var black = n == 1 ? "0" : "0,0,0", white = n == 1 ? "255" : "255,255,255";
							bw = (first.join(",") == black && second.join(",") == white) || (first.join(",") == white && second.join(",") == black);
						}
						if (!bw) reason = "1-bit colour palette";
					} else {
						reason = "1-bit " + csName;
					}
					if (bw) {
						// CCITTFactory reads each pixel's colour, not its palette index, so a 1-bit image
						// (black-and-white palette in either order) goes in as it is; anything else is
						// first drawn into a 1-bit image
						var binary = xo.getImage();
						if (binary.getColorModel().getPixelSize() != 1) {
							// An indexed source can't go straight into a 1-bit image ("Destination
							// ColorSpace is undefined"), so it goes through RGB first
							var copy = java.awt.image.AffineTransformOp;
							var rgb = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
							new copy(new java.awt.geom.AffineTransform(), copy.TYPE_NEAREST_NEIGHBOR).filter(binary, rgb);
							var bin = new BufferedImage(w, h, BufferedImage.TYPE_BYTE_BINARY);
							new copy(new java.awt.geom.AffineTransform(), copy.TYPE_NEAREST_NEIGHBOR).filter(rgb, bin);
							binary = bin;
						}
						candidate = pdfbox.pdmodel.graphics.image.CCITTFactory.createFromImage(doc, binary);
						method = "ccitt_g4";
					}
				} else if (bpc != 8) {
					reason = bpc + "-bit";
				} else if (["DeviceRGB", "DeviceGray", "ICCBased"].indexOf(csName) === -1
						|| (csName == "ICCBased" && [1, 3].indexOf(cs.getNumberOfComponents()) === -1)) {
					reason = csName + (csName == "ICCBased" ? " " + cs.getNumberOfComponents() : "");
				} else if (maskItem instanceof pdfbox.cos.COSArray) {
					reason = "colour-key mask";                // JPEG changes values, so the key would no longer match
				} else {
					var gray = csName == "DeviceGray" || (csName == "ICCBased" && cs.getNumberOfComponents() == 1);
					var img = masked ? xo.getOpaqueImage() : xo.getImage();
					method = masked ? "jpeg_masked" : csName == "ICCBased" ? "jpeg_icc" : gray ? "jpeg_gray" : "jpeg_rgb";

					// Near-gray colour on a whole-page scan: sample about 10,000 pixels; if almost none
					// have more than grayTolerance between channels, the colour is scanner noise.
					if (!gray && !masked && wholePage && grayTolerance > 0) {
						var step = Math.max(1, Math.floor(Math.sqrt(w * h / 10000)));
						var samples = 0, colourful = 0;
						for (var y = 0; y < h; y += step) {
							for (var x = 0; x < w; x += step) {
								var rgb = img.getRGB(x, y);
								var r = (rgb >> 16) & 255, g = (rgb >> 8) & 255, bl = rgb & 255;
								if (Math.max(r, g, bl) - Math.min(r, g, bl) > grayTolerance) colourful++;
								samples++;
							}
						}
						if (colourful / samples < 0.002) {
							gray = true;
							extra.push("to_gray");
						}
					}
					if (gray && img.getType() != BufferedImage.TYPE_BYTE_GRAY) {
						// Luminance (Rec. 601) into a gray image, band by band
						var grayImg = new BufferedImage(w, h, BufferedImage.TYPE_BYTE_GRAY);
						var bands = img.getSampleModel().getNumBands();   // not getRaster().getNumBands(): the raster's class is internal
						var row = bands >= 3 ? [0.299, 0.587, 0.114] : [1];
						for (var extraBand = row.length; extraBand < bands; extraBand++) row.push(0);
						new java.awt.image.BandCombineOp([row], null).filter(img.getRaster(), grayImg.getRaster());
						img = grayImg;
					}
					if (wholePage && !masked && maxDpi > 0 && dpi > maxDpi * 1.05) {
						var f = maxDpi / dpi;
						img = new BufferedImage(img.getColorModel(), new java.awt.image.AffineTransformOp(
							java.awt.geom.AffineTransform.getScaleInstance(f, f), java.awt.image.AffineTransformOp.TYPE_BILINEAR)
							.filter(img.getRaster(), null), img.isAlphaPremultiplied(), null);
						extra.push("dpi_capped");
					}
					candidate = pdfbox.pdmodel.graphics.image.JPEGFactory.createFromImage(doc, img, quality);
					if (masked) {
						// The masks go across unchanged: lossless, and the same objects
						if (hasSMask) candidate.getCOSObject().setItem(COSName.SMASK, cos.getItem(COSName.SMASK));
						if (maskItem instanceof pdfbox.cos.COSStream) candidate.getCOSObject().setItem(COSName.MASK, cos.getItem(COSName.MASK));
					}
				}

				if (candidate != null && candidate.getCOSObject().getLength() >= cos.getLength()) {
					reason = "not smaller";
					candidate = null;
				}
			} catch (e) {
				reason = "error: " + e;
				candidate = null;
			}

			if (candidate == null) {
				result.skipped[reason] = (result.skipped[reason] || 0) + 1;
				continue;
			}
			if (cos.getBoolean(COSName.INTERPOLATE, false)) candidate.setInterpolate(true);
			replaced.put(cos, candidate);
			resources.put(names[k], candidate);
			result.methods[method] = (result.methods[method] || 0) + 1;
			result.saved[method] = (result.saved[method] || 0) + (cos.getLength() - candidate.getCOSObject().getLength());
			for (var x2 = 0; x2 < extra.length; x2++) result.methods[extra[x2]] = (result.methods[extra[x2]] || 0) + 1;
		}
	}

	try {
		doc = pdfbox.pdmodel.PDDocument.load(pdfBytes);
		var out;
		try {
			if (doc.isEncrypted()) throw new Error("encrypted PDF");
			result.pages = doc.getNumberOfPages();
			for (var p = 0; p < result.pages; p++) {
				var page = doc.getPage(p);
				var box = page.getMediaBox();
				walk(page.getResources(), box.getWidth(), box.getHeight(), 0);
			}
			if (replaced.size() > 0) {
				var baos = new java.io.ByteArrayOutputStream();
				doc.save(baos);
				out = baos.toByteArray();
			}
		} finally {
			doc.close();
		}

		if (out != null) {
			var check = pdfbox.pdmodel.PDDocument.load(out);
			var checkPages;
			try { checkPages = check.getNumberOfPages(); } finally { check.close(); }
			if (checkPages != result.pages) {
				result.error = "output has " + checkPages + " pages, expected " + result.pages + "; original kept";
			} else if (out.length < pdfBytes.length) {
				result.bytes = out;
				result.changed = true;
				result.after = out.length;
			}
		}
	} catch (e) {
		result.error = "" + e + "; original kept";
	}

	var parts = [];
	for (var m in result.methods) parts.push(m + " " + result.methods[m]);
	var skips = [];
	for (var sk in result.skipped) skips.push(sk + " " + result.skipped[sk]);
	result.summary = result.pages + " pages, " + result.before + " -> " + result.after + " bytes"
		+ (result.changed ? "" : " (unchanged)") + "; " + (parts.length ? parts.join(", ") : "no images recompressed")
		+ (skips.length ? "; skipped: " + skips.join(", ") : "") + (result.error ? "; ERROR " + result.error : "");
	return result;
}
