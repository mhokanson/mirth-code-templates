// ================================================================================================
// Results - a report as a PDF
// ================================================================================================
// Fills a page with the report and returns it as a PDF, in one line of base64. Changes nothing in
// the message. Both arguments are optional:
//
//     reportPDF()                             the message, on the default page
//     reportPDF("clinicC", values)            a page kept here, the caller's values
//     reportPDF($gc('reportTemplate'))        the message, on the caller's page
//     reportPDF(undefined, values)            the default page, the caller's values
//
// TEMPLATE, the page. How it is read, after trimming:
//
//     left out, undefined or ""     "default"
//     starts with "<"               a page of the caller's own, used as it is: XHTML, well-formed,
//                                   every tag closed. Keep it in the channel's Deploy script ($gc)
//                                   or an office's config, never in the message
//     anything else                 the name of a page kept here, exactly as written below. A name
//                                   it does not know is an error that lists the names
//     null                          an error: it is what a misspelled $gc name gives, and must not
//                                   quietly print the default page
//
// The pages kept here. Both carry the logo in LOGO_DATA_URI and Hospital A's address: a channel
// for another organization gives its own page.
//
//     "default"     any report. Fills from the message alone
//     "clinicC"     one order's results as a table. Its caller gives the values: it prints
//                   {{collectionTime}}, {{interpretingProvider}} and {{labShade}}, which are not read
//                   from the message
//
// A new page: add it to the list at the top of the function, and here.
//
// VALUES, what to print. Left out, they are read from msg, and a message that arrived with a
// document of its own (an ED observation) gives that document back, not a new page. Given, msg is
// not read at all. Null is an error.
//
// PLACEHOLDERS. {{name}} prints one value. These are read from the message:
//
//     patientName  birthDate  age  sex  medicalRecordNumber  accountNumber  patientType  location
//     title  accession  reportStatus  orderingProvider  observationTime  generated
//
// The second line describes the document (TXA) when there is one, else the first order.
//
// SECTIONS. {{#name}}...{{/name}} prints what it holds once per item, and nothing at all when
// there are none. There are four, and no others:
//
//     {{#obx}}      each observation, in order:
//                       {{label}} {{value}} {{units}} {{range}} {{flag}} {{status}} {{abnormal}}
//                       {{#lines}}   its value's lines: each OBX-5 repetition, and each \.br\
//                       {{#notes}}   the lines of the notes (NTE) that follow it
//     {{#orders}}   each ORC/OBR pair:
//                       {{title}} {{accession}} {{reportStatus}} {{orderingProvider}} {{observationTime}}
//                       {{#notes}}   the lines of its own notes, the ones before its first result
//                       {{#obx}}     its observations
//     {{#notes}}    outside those two, the lines of every note that follows no observation
//     {{#lines}}    only inside {{#obx}}
//
// {{#lines}} and {{#notes}} hold {{text}}. Inside a section, the values outside it can still be
// printed. {{value}} is the lines in one, with line breaks (CSS: white-space: pre-wrap).
// {{abnormal}} is "abnormal" when the flag is neither blank nor N, else blank: a class to set bold.
// {{shade}} is "alt" on every other item of a section, the first included, else blank: a class to
// stripe a table's rows. Notes and lines inside a section take its shade. A table of lab results:
//
//     {{#orders}}<h3>{{title}}</h3><table>
//     {{#obx}}<tr class="{{shade}}"><td>{{label}}</td><td class="{{abnormal}}">{{value}} {{units}}</td><td>{{range}}</td></tr>{{/obx}}
//     </table>{{/orders}}
//
// A caller's own values are an object. Any names will do for single values. A section is an
// array of objects with the names above, for example
// { title: "...", obx: [{ label: "...", lines: [{ text: "..." }], notes: [] }] }. An item may give
// its own shade.
//
// Every value is escaped, so report text such as "<5 mm" or "R&D" cannot break the page. Do not
// escape values yourself.
//
// FAILS LOUDLY, by throwing, on a placeholder or section it does not know or has no value for
// (also inside a section that is empty this time), and on one that is malformed or not closed.
//
// The renderer is the one already running in production for Clinic C (Flying Saucer 9.0.1 over
// iText 2.1.7, both shipped in Mirth's doc extension), unchanged.
//
// The only code that makes a PDF, in this library or in a results channel.
// ================================================================================================
function reportPDF(template, values) {

    // LOGO_DATA_URI is a placeholder: a transparent 1x1 PNG, so the pages render as they are.
    // Put your own logo here as a data: URI (data:image/png;base64,... or data:image/jpeg;base64,...).
    // The default page draws it at 212 by 39 points, the clinicC page at 45 pixels high.
    var LOGO_DATA_URI = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

    // The templates kept here, by name.
    var templates = {

        // As the Grid's PDF of a test transcription: logo, address, the patient and the report in
        // two columns, "Test:" and the title, then each observation as a block. The logo is drawn
        // at 212 by 39 points.
        // Margins 3/8 inch, as measured on it. The whole header repeats on every page: it is the head
        // of a table the renderer repeats (-fs-table-paginate).
        "default": [
            '<!DOCTYPE html>',
            '<html>',
            '<head><style>',
            '@page { size: letter; margin: 0.375in 0.375in 0.7in;',
            '  @bottom-left { content: "Generated: {{generated}}"; font: 8pt Courier; }',
            '  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Courier; } }',
            'body { font: 10pt Courier, monospace; margin: 0; }',
            'table { width: 100%; border-collapse: collapse; table-layout: fixed; } td { vertical-align: top; }',
            'hr { border: 0; border-top: 1px solid #000; }',
            '.head { font-style: italic; font-weight: bold; line-height: 14.4pt; }',
            'td { padding: 0; }',
            '.block { white-space: pre-wrap; line-height: 10pt; margin-bottom: 4pt; }',
            '.line { page-break-inside: avoid; }',
            'table.page { -fs-table-paginate: paginate; }',
            '</style></head>',
            '<body>',
            '<table class="page"><thead><tr><td>',
            '<img src="' + LOGO_DATA_URI + '" style="width: 212pt; height: 39pt;"/>',
            '<div class="head">Hospital A<br/>123 Main St.<br/>Anytown, OR 97000<br/>Phone: 555-555-0100</div>',
            '<hr/>',
            '<table class="head">',
            '<col width="50%"/><col width="50%"/>',
            '<tr><td>Patient Name: {{patientName}}</td><td>DOB: {{birthDate}}, Age: {{age}} Y, Sex: {{sex}}</td></tr>',
            '<tr><td>Med Rec #: {{medicalRecordNumber}}</td><td>Account #: {{accountNumber}}</td></tr>',
            '<tr><td>Accession #: {{accession}}</td><td>Report Status: {{reportStatus}}</td></tr>',
            '<tr><td>Ordering Provider: {{orderingProvider}}</td><td>Observation Time: {{observationTime}}</td></tr>',
            '<tr><td colspan="2">Patient Type: {{patientType}}, Location: {{location}}</td></tr>',
            '</table>',
            '<hr/>',
            '<p class="head">Test: {{title}}</p>',
            '</td></tr></thead><tbody><tr><td>',
            // One line: .block keeps white space, so a line break here would print.
            '{{#obx}}<div class="block">{{#lines}}<div class="line">{{text}}</div>{{/lines}}{{#notes}}<div class="line">{{text}}</div>{{/notes}}</div>{{/obx}}',
            '</td></tr></tbody></table>',
            '</body>',
            '</html>'
        ].join('\n'),

        // Clinic C's: Hospital A's logo and address, the patient and the order, then a table of the
        // order's results, shaded by turns, and the performing lab.
        "clinicC": [
            '<!DOCTYPE html>',
            '<html>',
            '<head><style>',
            '@page { size: letter; margin: 0.5in 0.5in 0.75in;',
            '  @bottom-left { content: "Generated: {{generated}}"; font: 8pt Courier; }',
            '  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Courier; } }',
            'body { font: 10pt Courier, monospace; }',
            'table { width: 100%; border-collapse: collapse; } td { vertical-align: top; }',
            'th { text-align: left; border-bottom: 1px solid #000; }',
            'hr { border: 0; border-top: 1px solid #000; } tr.alt td { background: #e8e8e8; }',
            '.pre { white-space: pre-wrap; } .note { padding-left: 1.5em; white-space: pre-wrap; }',
            '.abnormal { font-weight: bold; }',
            '</style></head>',
            // No line break beside the logo: the page would print it, as a space, and move down.
            '<body><img src="' + LOGO_DATA_URI + '" height="45"/>' +
            '<div><i>Hospital A<br/>123 Main St.<br/>Anytown, OR 97000<br/>Phone: 555-555-0100</i></div>',
            '<hr/>',
            '<table style="font-style:italic; table-layout:fixed;">',
            '<col width="50%"/><col width="50%"/>',
            '<tr><td>Patient Name: {{patientName}}</td><td>DOB: {{birthDate}}, Age: {{age}} Y, Sex: {{sex}}</td></tr>',
            '<tr><td>Med Rec #: {{medicalRecordNumber}}</td><td>Account #: {{accountNumber}}</td></tr>',
            '<tr><td>Accession #: {{accession}}</td><td>Report Status: {{reportStatus}}</td></tr>',
            '<tr><td>Ordering Provider: {{orderingProvider}}</td><td>Collection Time: {{collectionTime}}</td></tr>',
            '<tr><td>Patient Type: {{patientType}}, Location: {{location}}</td><td>Interpreting Provider: {{interpretingProvider}}</td></tr>',
            '</table>',
            '<hr/>',
            '<p style="font-style:italic;">Test: {{title}}</p>',
            '<table class="results">',
            '<tr><th>Assessment/Test Name</th><th>Result</th><th>Abnormal</th><th>Units</th><th>Normal Range</th><th>Status</th></tr>',
            '{{#notes}}<tr class="{{shade}}"><td colspan="5">Note</td><td>{{reportStatus}}</td></tr>',
            '<tr class="{{shade}}"><td colspan="6" class="note">{{text}}</td></tr>{{/notes}}',
            '{{#obx}}<tr class="{{shade}}"><td>{{label}}</td><td class="pre {{abnormal}}">{{value}}</td><td class="{{abnormal}}">{{flag}}</td>',
            '<td>{{units}}</td><td class="pre">{{range}}</td><td>{{status}}</td></tr>',
            '{{#notes}}<tr class="{{shade}}"><td colspan="6" class="note">{{text}}</td></tr>{{/notes}}{{/obx}}',
            '<tr class="{{labShade}}"><td colspan="5">Performing Lab:</td><td>{{reportStatus}}</td></tr>',
            '<tr class="{{labShade}}"><td colspan="6" class="note">{{location}}</td></tr>',
            '</table>',
            '</body>',
            '</html>'
        ].join('\n')
    };

    if (template === null) { throw new Error("reportPDF: the template passed is null"); }
    template = template === undefined ? "" : String(template).trim();
    if (template.charAt(0) !== "<") {
        var templateName = template || "default";
        if (!templates.hasOwnProperty(templateName)) {
            throw new Error("reportPDF: there is no template \"" + templateName.substring(0, 40) + "\". Give one of " +
                Object.keys(templates).join(", ") + ", or a page of your own, starting with <");
        }
        template = templates[templateName];
    }
    if (values === null) { throw new Error("reportPDF: the values passed are null"); }

    if (values === undefined) {

        // A document the message arrived with is the report.
        for each (var arrivedObx in msg['OBX']) {
            if (arrivedObx['OBX.2']['OBX.2.1'].toString() === "ED") {
                return arrivedObx['OBX.5']['OBX.5.5'].toString();
            }
        }

        // Dates print as the Grid's page did: "02/01/2003" for the birth date, "Jan 15, 2026" for
        // the observation. Result status, as the Clinic C channel names it.
        var resultStatusNames = { "F": "Final", "P": "Preliminary", "C": "Corrected", "A": "Amended", "X": "Canceled" };

        // --------------------------------------------------------------------------------------
        // The orders, the observations and the notes, in message order. A note belongs to the
        // observation before it, or, before an order's first observation, to the order ("Reason
        // for exam:->..."), which the Grid's page leaves out.
        // --------------------------------------------------------------------------------------
        var orders = [], observations = [], otherNotes = [];
        var commonOrder = null, order = null, observation = null;
        for each (var seg in msg.children()) {
            var segName = seg.name().toString();
            if (segName == 'ORC') { commonOrder = seg; continue; }
            if (segName == 'OBR') {
                var fromCommonOrder = commonOrder !== null && commonOrder['ORC.12']['ORC.12.1'].toString() !== "";
                var orderedBy = fromCommonOrder ? commonOrder['ORC.12'] : seg['OBR.16'];
                var orderedByField = fromCommonOrder ? 'ORC.12' : 'OBR.16';
                var resultStatus = seg['OBR.25']['OBR.25.1'].toString();
                var resultDate = seg['OBR.7']['OBR.7.1'].toString().substring(0, 8);
                order = {
                    title: seg['OBR.4']['OBR.4.2'].toString(),
                    // The filler order number. SEEN: "Accession #: 20001", the test's OBR-3,
                    // where ORC-2 held 200001 (the Clinic C channel prints ORC-2).
                    accession: seg['OBR.3']['OBR.3.1'].toString(),
                    reportStatus: resultStatusNames.hasOwnProperty(resultStatus) ? resultStatusNames[resultStatus] : resultStatus,
                    orderingProvider: orderedBy.length() > 0 ? (orderedBy[0][orderedByField + '.3'] + ' ' + orderedBy[0][orderedByField + '.2']).trim() : '',
                    observationTime: resultDate.length === 8 ? DateUtil.convertDate('yyyyMMdd', 'MMM d, yyyy', resultDate) : '',
                    notes: [],
                    obx: []
                };
                orders.push(order);
                commonOrder = null;
                observation = null;
                continue;
            }
            if (segName != 'OBX' && segName != 'NTE') { continue; }

            // A line per repetition of OBX-5 or NTE-3: its first component, but for two types whose
            // first component is not the value. A structured number (SN, "<^10") is its components
            // together, a coded entry (CE, CWE) its text. An "&" sent unescaped splits a component
            // in two in Mirth, and is put back.
            var rawLines = [], valueType = seg['OBX.2']['OBX.2.1'].toString();
            for each (var repetition in seg[segName == 'OBX' ? 'OBX.5' : 'NTE.3']) {
                var components = [];
                for each (var component in repetition.children()) {
                    var subcomponents = [];
                    for each (var subcomponent in component.children()) { subcomponents.push(subcomponent.toString()); }
                    components.push(subcomponents.join('&'));
                }
                rawLines.push(valueType === "SN" ? components.join('')
                    : (["CE", "CWE"].indexOf(valueType) !== -1 && components[1]) || components[0] || '');
            }
            // HL7 escapes are written out: the Grid's PDF showed "&" and "~" where the message had
            // \T\ and \R\, and \.br\ is a line break.
            var segText = rawLines.join('\n').split('\\.br\\').join('\n').split('\\T\\').join('&')
                .split('\\R\\').join('~').split('\\S\\').join('^').split('\\F\\').join('|').split('\\E\\').join('\\');
            // The renderer drops a line's leading spaces and gives an empty line no height; the
            // Grid's page kept both (a four-space indent, a blank line for an empty OBX). So
            // leading spaces become no-break spaces, and an empty line one no-break space.
            var segLines = segText.split('\n');
            for (var sl = 0; sl < segLines.length; sl++) {
                segLines[sl] = { text: segLines[sl].replace(/^ +/, function (spaces) { return spaces.replace(/ /g, '\u00a0'); }) || '\u00a0' };
            }

            if (segName == 'OBX') {
                observation = {
                    label: seg['OBX.3']['OBX.3.2'].toString() || seg['OBX.3']['OBX.3.1'].toString(),
                    value: segText,
                    units: seg['OBX.6']['OBX.6.1'].toString(),
                    range: seg['OBX.7']['OBX.7.1'].toString(),
                    flag: seg['OBX.8']['OBX.8.1'].toString(),
                    status: seg['OBX.11']['OBX.11.1'].toString(),
                    abnormal: ["", "N"].indexOf(seg['OBX.8']['OBX.8.1'].toString()) === -1 ? 'abnormal' : '',
                    lines: segLines,
                    notes: []
                };
                observations.push(observation);
                if (order !== null) { order.obx.push(observation); }
            } else if (observation !== null) {
                observation.notes = observation.notes.concat(segLines);
            } else {
                otherNotes = otherNotes.concat(segLines);
                if (order !== null) { order.notes = order.notes.concat(segLines); }
            }
        }

        // --------------------------------------------------------------------------------------
        // The single values, as on one Grid PDF of a test transcription, and a test radiology
        // report:
        //
        //     Patient Name: MCTESTFACE, TESTY           DOB: 02/01/2003, Age: 23 Y, Sex: F
        //     Med Rec #: 123456                         Account #:
        //     Accession #:                              Report Status: Authenticated
        //     Ordering Provider:                        Observation Time: Jan 15, 2026
        //     Patient Type: O, Location:
        //     Test: OP NOTE
        // --------------------------------------------------------------------------------------
        var birthDateRaw = msg['PID']['PID.7']['PID.7.1'].toString().substring(0, 8);
        values = {
            patientName: (msg['PID']['PID.5'][0]['PID.5.1'] + ', ' + msg['PID']['PID.5'][0]['PID.5.2'] + ' ' + msg['PID']['PID.5'][0]['PID.5.3']).trim(),
            birthDate: birthDateRaw.length === 8 ? DateUtil.convertDate('yyyyMMdd', 'MM/dd/yyyy', birthDateRaw) : '',
            age: birthDateRaw.length === 8
                ? String(java.time.Period.between(java.time.LocalDate.parse(birthDateRaw, java.time.format.DateTimeFormatter.BASIC_ISO_DATE), java.time.LocalDate.now()).getYears())
                : '',
            sex: msg['PID']['PID.8']['PID.8.1'].toString(),
            // The first identifier, whatever the office's assigning authority left in PID-3.
            medicalRecordNumber: String($c('firstPatientId') || msg['PID']['PID.3'][0]['PID.3.1'].toString()),
            accountNumber: msg['PID']['PID.18']['PID.18.1'].toString(),
            patientType: msg['PV1']['PV1.2']['PV1.2.1'].toString(),
            location: msg['PV1']['PV1.3']['PV1.3.1'].toString(),
            title: orders.length > 0 ? orders[0].title : '',
            accession: orders.length > 0 ? orders[0].accession : '',
            reportStatus: orders.length > 0 ? orders[0].reportStatus : '',
            orderingProvider: orders.length > 0 ? orders[0].orderingProvider : '',
            observationTime: orders.length > 0 ? orders[0].observationTime : '',
            generated: DateUtil.getCurrentDate('MM/dd/yyyy HH:mm'),
            orders: orders,
            obx: observations,
            notes: otherNotes
        };

        // A document is described by its TXA, and the Grid's page gave it no accession or provider.
        if (msg['TXA'].length() > 0) {
            values.title = msg['TXA']['TXA.2']['TXA.2.2'].toString() || msg['TXA']['TXA.2']['TXA.2.1'].toString();
            // A report that arrived as an MDM (one EHR's radiology feed) names its exam in a "Document
            // Title" observation, and TXA-2 holds only "RADIOLOGY": the exam is the title.
            for each (var titleObx in msg['OBX']) {
                if (titleObx['OBX.3']['OBX.3.1'].toString() === "Title" && titleObx['OBX.3']['OBX.3.2'].toString() === "Document Title") {
                    values.title = titleObx['OBX.5']['OBX.5.1'].toString() || values.title;
                    break;
                }
            }
            values.accession = '';
            values.orderingProvider = '';
            // HL7 table 0271, document completion status. Grid table: none; SEEN AU. A report the
            // report that arrived as an MDM carries the order's result status in TXA-17 ("F").
            var documentStatusNames = { "AU": "Authenticated", "LA": "Legally authenticated", "DI": "Dictated",
                "DO": "Documented", "IN": "Incomplete", "IP": "In progress", "PA": "Pre-authenticated" };
            var documentStatus = msg['TXA']['TXA.17']['TXA.17.1'].toString();
            values.reportStatus = documentStatusNames.hasOwnProperty(documentStatus) ? documentStatusNames[documentStatus]
                : (resultStatusNames.hasOwnProperty(documentStatus) ? resultStatusNames[documentStatus] : documentStatus);
            var documentDate = msg['TXA']['TXA.4']['TXA.4.1'].toString().substring(0, 8);
            values.observationTime = documentDate.length === 8 ? DateUtil.convertDate('yyyyMMdd', 'MMM d, yyyy', documentDate) : '';
        }
    }

    // ------------------------------------------------------------------------------------------
    // Fill the template. The sections and what an item of each holds; a blank item of each, as
    // here, is what an empty section is checked against.
    // ------------------------------------------------------------------------------------------
    var blankItems = {
        orders: { title: '', accession: '', reportStatus: '', orderingProvider: '', observationTime: '', notes: [], obx: [] },
        obx: { label: '', value: '', units: '', range: '', flag: '', status: '', abnormal: '', lines: [], notes: [] },
        lines: { text: '' },
        notes: { text: '' }
    };

    // A function because sections nest: it fills what a section holds by calling itself. In one
    // pass, so text inside a value is never read as a placeholder. The last alternative catches
    // any "{{" the others did not: a misspelled marker, or a section that is not closed.
    function fill(part, scope) {
        return part.replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}|\{\{(\w+)\}\}|\{\{[^\n]{0,40}/g, function (marker, section, inside, name) {
            if (section) {
                if (!blankItems.hasOwnProperty(section)) { throw new Error("reportPDF: there is no section {{#" + section + "}}"); }
                if (!scope.hasOwnProperty(section) || !Array.isArray(scope[section])) {
                    throw new Error("reportPDF: the template has {{#" + section + "}} where there is no list for it");
                }
                var filled = "", items = scope[section].length > 0 ? scope[section] : [blankItems[section]];
                for (var i = 0; i < items.length; i++) {
                    // What is outside the section, then the item's own values over it. One the item
                    // lacks is taken away, not read from outside.
                    var itemScope = {};
                    for (var outer in scope) { itemScope[outer] = scope[outer]; }
                    for (var field in blankItems[section]) {
                        if (items[i].hasOwnProperty(field)) { itemScope[field] = items[i][field]; } else { delete itemScope[field]; }
                    }
                    if (items[i].hasOwnProperty('shade')) { itemScope.shade = items[i].shade; }
                    else if (["orders", "obx"].indexOf(section) !== -1 || !scope.hasOwnProperty('shade')) { itemScope.shade = i % 2 === 0 ? 'alt' : ''; }
                    filled += fill(inside, itemScope);
                }
                return scope[section].length > 0 ? filled : "";
            }
            if (!name) { throw new Error("reportPDF: not a placeholder, or a section not opened or not closed: " + marker); }
            if (!scope.hasOwnProperty(name) || scope[name] === null || scope[name] === undefined) {
                throw new Error("reportPDF: the template has {{" + name + "}} and there is no value for it");
            }
            if (Array.isArray(scope[name])) { throw new Error("reportPDF: {{" + name + "}} is a section: write {{#" + name + "}}...{{/" + name + "}}"); }
            return String(scope[name]).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
        });
    }
    var html = fill(template, values);

    // Render. Unchanged from the Clinic C production code. Images are given in the page as data: URIs.
    var os = new java.io.ByteArrayOutputStream();
    var renderer = new org.xhtmlrenderer.pdf.ITextRenderer();
    var ctx = renderer.getSharedContext();

    // Flying Saucer 9.0.1 ignores data: URIs; decode them in memory
    var fallback = new org.xhtmlrenderer.pdf.ITextUserAgent(renderer.getOutputDevice());
    var ua = new JavaAdapter(org.xhtmlrenderer.pdf.ITextUserAgent, {
        getImageResource: function (uri) {
            if (String(uri).indexOf('data:') != 0) return fallback.getImageResource(uri);
            var img = com.lowagie.text.Image.getInstance(java.util.Base64.getDecoder().decode(String(uri).split(',')[1]));
            img.scaleAbsolute(img.getPlainWidth() * ctx.getDotsPerPixel(), img.getPlainHeight() * ctx.getDotsPerPixel());
            return new org.xhtmlrenderer.resource.ImageResource(uri, new org.xhtmlrenderer.pdf.ITextFSImage(img));
        }
    }, renderer.getOutputDevice());
    ua.setSharedContext(ctx);
    fallback.setSharedContext(ctx);
    ctx.setUserAgentCallback(ua);

    renderer.setDocumentFromString(html);
    renderer.layout();
    renderer.createPDF(os);
    os.close();
    // Not FileUtil.encode: it inserts \r\n every 76 chars, which would break the HL7 segment
    return String(java.util.Base64.getEncoder().encodeToString(os.toByteArray()));
}
