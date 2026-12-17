# addToChangelog

Keeps a running record of what scripts changed in a message, written as diff lines in the style of `git diff`: `-` for what was there, `+` for what replaced it. The caller names the change and says where it happened; nothing is computed, copied or compared, so it costs almost nothing on a busy channel. The record lives in the channel map as a JSON array, ready to store with the message (see [msgToJSON](msgToJSON.md)).

## Signature

```javascript
addToChangelog(payload)
```

| Property | Type | Meaning |
| --- | --- | --- |
| `caller` | String | Where the change happened, for example `source::2::Convert MDM to ORU` (connector, step number, step name). Mirth gives scripts no step number or name, so the caller supplies it. The channel ID is added automatically. |
| `changes` | Array of strings | Diff lines. Each starts with `-` or `+`, then a location, then a space and the value. A location on its own means a whole segment or field was removed or added. |

Returns nothing. Appends one entry to `$c('msg_changelog')`.

## Usage

In a transformer step:

```javascript
var oldType = msg['MSH']['MSH.9']['MSH.9.1'].toString() + '^' + msg['MSH']['MSH.9']['MSH.9.2'].toString();
msg['MSH']['MSH.9']['MSH.9.1'] = 'ORU';
msg['MSH']['MSH.9']['MSH.9.2'] = 'R01';
delete msg['ZPD'];

addToChangelog({
    caller:  'source::2::Convert MDM to ORU',
    changes: ['-MSH-9 ' + oldType, '+MSH-9 ORU^R01', '-ZPD']
});
```

Two calls later, `$c('msg_changelog')` holds:

```json
[
  {"n":1,"caller":"7f3c...::source::2::Convert MDM to ORU","message_id":42,"changes":["-MSH-9 MDM^T02","+MSH-9 ORU^R01","-ZPD"]},
  {"n":2,"caller":"7f3c...::destination 1::1::Fix provider","message_id":42,"changes":["-OBR-16 12345^SMITH^JOHN","+OBR-16 1234567893^SMITH^JOHN"]}
]
```

## Keeping it small

- Log only what changed, at the smallest location that describes it (`OBX-5`, not the whole OBX).
- A removed or added segment is logged by name only (`-ZPD`, `+OBR`). Mirth already keeps the raw and transformed message, so the full content is there if you need it.
- Values over 100 characters are cut to their first 40 plus their length, for example `+OBX-5 JVBERi0xLjcKJeLjz9MKMSAwIG9iago8PC9U... (482113 chars)`, so an embedded PDF can never balloon the changelog.
- One call per logical change, with all its lines, rather than one call per line: the caller and message ID are stored once per entry.

## Gotchas

- A malformed payload (no caller, no changes, or a line without a leading `-` or `+` and a location) throws. A bad call is a bug in the caller and should surface the first time the step runs.
- The changelog is per connector message: a destination starts from the channel map it inherits from the source.
- The key name `msg_changelog` is what [msgToJSON](msgToJSON.md) reads. Change both together.
