# Upload format

The app works without a server. If you set an address on the Uploads screen, it sends its sign-in logs there. Only `https://` addresses are taken.

## Request

`POST` to your address, with `Content-Type: application/json` and up to 50 logs, oldest first:

```json
{
  "version": 1,
  "logs": [
    {
      "id": "0f8c6c1e2b7d4a5f9e3b1c2d4e5f6a7b",
      "personId": "9b1d...",
      "time": 1797984000000,
      "result": "match",
      "similarity": 0.71,
      "liveScore": 0.98
    }
  ]
}
```

- `personId` is a random ID, and `null` if nobody was recognised. Names, pictures and face data are never sent.
- `time` is in milliseconds since 1970, by the phone's clock.
- `result` is `match`, `no_match`, `spoof_suspected`, `challenge_failed` or `error`.
- `liveScore` is `null` in logs from old versions.

## Answer

Status 200, with the IDs you have saved:

```json
{ "accepted": ["0f8c6c1e2b7d4a5f9e3b1c2d4e5f6a7b"] }
```

The phone deletes exactly these logs and keeps all others. So save first, then answer.

**The same log can arrive twice**, for example when the connection breaks before your answer arrives. Use `id` as a unique key, and list a log you already have as accepted.

## When something goes wrong

- No answer in 15 seconds, or status 408, 429 or 5xx: the app tries again after 1, 2 and 4 seconds, then stops until the next upload.
- Any other status, or an answer without `accepted`: the app stops at once and shows the error.

The next upload starts when the network comes back, every five minutes while the app is open, or when you tap "Upload now".

There is no login in this format. If your server needs one, put a secret in the address, such as `https://example.com/logs?key=...`. The address is stored encrypted on the phone.
