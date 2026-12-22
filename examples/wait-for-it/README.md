# Wait for it: retry until a related record exists

The same queue that holds a result can wait for something else. Here a destination sends a
record related to the result (a visit registration) that often arrives after the result itself.
Rather than a daily script that scans for matches, the destination retries every hour until the
record is there.

| File | What it is |
|---|---|
| [wait-writer.js](wait-writer.js) | The JavaScript Writer script: look up, send if found, otherwise `QUEUED`, give up after seven days |

## Destination settings

- **Connector type:** JavaScript Writer
- **Queue Messages:** Always
- **Retry interval:** one hour

## Behavior

| Situation | Answer |
|---|---|
| Record found and sent | `SENT` |
| Not found yet | `QUEUED`, tried again in an hour |
| After the first day, not a sixth attempt | `QUEUED` without a lookup, to spare the service |
| Lookup or send failed | `QUEUED`, with the reason in the response |
| Seven days passed, no record | `SENT`, "no record", nothing more tried |
| Seven days passed, still failing | `ERROR`, with the last reason on the message |

`connectorMessage.getSendAttempts()` counts the attempts before the current one, which is what
the spacing rule uses.

## Simplified

The lookup assumes a generic REST service returning `{"records": [{"content": "..."}]}`, and
`sendFile` stands for your own delivery code template. Swap in your own.
