// ================================================================================================
// Results - several OBX segments delivered as NTE segments
// ================================================================================================
// The Grid's EMR_ConvertOBXtoNTE, with EMR_SplitNTERepetitions. It is an EMR setting, switched on
// per result type by each EMR profile, and it is not specific to one feed. A code template
// because more than one interface's tier 2 calls it:
//
//   Hospital B - Athena  Microbiology - Textual, Pathology, Radiology, Transcription
//   Hospital B - eCW     Blood Bank, Pathology, Radiology, and Pathology PDF by an expression
//
// It cannot run in tier 1: which result types are converted depends on the EMR, and on Athena
// a transcription has to be converted from MDM to ORU first.
//
// Each order keeps its FIRST converted OBX, with OBX-5 emptied, and the text of every converted
// OBX in the order becomes notes beneath it, in order. A "~" repetition in OBX-5 is a note of
// its own, and an empty line is a note with nothing after its set ID:
//
//     OBX|1|TX|LAB12345^...||~INFLUENZA A BY PCR (LAB)~  Negative||Negative||||F|...
//     OBX|2|TX|LAB12345^...||~INFLUENZA B BY PCR (LAB)~  Negative||Negative||||F|...
//   becomes
//     OBX|1|TX|LAB12345^...||||Negative||||F|...
//     NTE|1
//     NTE|2||INFLUENZA A BY PCR (LAB)
//     NTE|3||  Negative
//     NTE|4
//     NTE|5||INFLUENZA B BY PCR (LAB)
//     NTE|6||  Negative
//
// The first OBX keeps everything else it carried (reference range, abnormal flag, status,
// performing lab). The later converted OBX segments go, with whatever they carried. Notes that
// sit between the OBR and the first OBX are order comments and stay where they are.
//
// textOnly = false   every OBX is converted. Seen on Athena and on eCW Radiology, where every
//                    sampled OBX is TX, or ST after the conversion from MDM. What the Grid does
//                    with a numeric OBX on one of these result types is not known.
// textOnly = true    only an OBX whose type is ST or TX is converted; any other stays an OBX
//                    where it was. This is eCW's Pathology PDF, which converts by an expression,
//                    "Convert ST to NTE if not numeric": the report text becomes
//                    notes and the ED-type OBX holding the PDF is delivered after them.
//                    The expression has a second condition, on the length of OBX-6, that the
//                    samples cannot show (OBX-6 is empty on every one) and is NOT ported.
//
// Set IDs are left to the caller, which renumbers them afterwards.
// ================================================================================================

function multiOBXtoNTE(textOnly) {
    var keptObservation = null;     // the first converted OBX of the order being walked
    var waitingNotes = [];          // that OBX's own text, placed once the next segment is known
    var convertedObservations = [];
    for each (var bodySegment in msg.children()) {
        var bodySegmentName = bodySegment.name().toString();
        if (waitingNotes.length > 0) {
            for (var w = 0; w < waitingNotes.length; w++) { msg.insertChildBefore(bodySegment, waitingNotes[w]); }
            waitingNotes = [];
        }
        if (bodySegmentName === "OBR") { keptObservation = null; continue; }
        if (bodySegmentName !== "OBX") { continue; }
        if (textOnly === true &&
                ["ST", "TX"].indexOf(bodySegment['OBX.2']['OBX.2.1'].toString()) === -1) { continue; }

        var noteLines = [];
        for each (var observationValue in bodySegment['OBX.5']) {
            noteLines.push(observationValue.toXMLString().replace(/<[^>]*>/g, ""));
        }
        if (noteLines.length === 0) { noteLines.push(""); }
        var notes = [];
        for (var l = 0; l < noteLines.length; l++) {
            if (noteLines[l] === "") {
                notes.push(<NTE><NTE.1><NTE.1.1>0</NTE.1.1></NTE.1></NTE>);
            } else {
                var note = <NTE><NTE.1><NTE.1.1>0</NTE.1.1></NTE.1><NTE.2><NTE.2.1/></NTE.2><NTE.3><NTE.3.1/></NTE.3></NTE>;
                note['NTE.3']['NTE.3.1'] = new XML("<t>" + noteLines[l] + "</t>").toString();
                notes.push(note);
            }
        }

        if (keptObservation === null) {
            keptObservation = bodySegment;
            while (bodySegment['OBX.5'].length() > 1) { delete bodySegment['OBX.5'][1]; }
            bodySegment['OBX.5'] = <OBX.5><OBX.5.1/></OBX.5>;
            waitingNotes = notes;
        } else {
            for (var n = 0; n < notes.length; n++) { msg.insertChildBefore(bodySegment, notes[n]); }
            convertedObservations.push(bodySegment);
        }
    }
    for (var e = 0; e < waitingNotes.length; e++) { msg.appendChild(waitingNotes[e]); }
    for (var d = convertedObservations.length - 1; d >= 0; d--) {
        delete msg.children()[convertedObservations[d].childIndex()];
    }
}
