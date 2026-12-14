# inbox-triage

An [n8n](https://n8n.io) workflow that triages incoming messages with Claude.
A webhook receives a message, Claude classifies it as **urgent / normal / spam**
and extracts structured fields, every message is logged to Google Sheets, and
urgent ones trigger a Telegram alert.

Built as my first n8n project, coming from a Node.js / NestJS / TypeScript backend background.

![Workflow in the n8n editor](docs/screenshots/workflow.png)
<!-- TODO: screenshot of the full canvas -->

## How it works

```mermaid
flowchart LR
    A[POST /webhook/inbox-triage<br/>name, email, message] --> B[Anthropic<br/>Claude Haiku 5.5<br/>classify + extract JSON]
    B --> C[Code: Parse & validate<br/>strict JSON, fallback on failure]
    C --> D[Google Sheets<br/>append row]
    D --> E{IF<br/>urgent OR parse failed?}
    E -- true --> F[Telegram alert]
    E -- false --> G((done))
```

| Node | What it does |
|---|---|
| **Webhook** | `POST /webhook/inbox-triage` with JSON `{ name, email, message }`. Responds immediately. |
| **Anthropic: Message a model** | Sends the message to Claude with a system prompt that demands a bare JSON object: `name`, `topic`, `request`, `category`. The message is wrapped in `<message>` tags and treated as untrusted data (prompt-injection guard). |
| **Parse & validate** (Code, JS) | Strips code fences or extra prose, `JSON.parse`s, checks `category` against an allow-list, trims and length-caps fields. **Never throws**: on bad output it returns `parse_ok: false` with the reason in `parse_error`. Email and original message come from the request, not the model. Source: [`code/parse-claude-output.js`](code/parse-claude-output.js). |
| **Google Sheets** | Appends one row per message, columns auto-mapped by name. |
| **IF** | `category === 'urgent' \|\| parse_ok !== true`, so a message Claude couldn't classify still gets a human look. |
| **Telegram** | Sends an alert with sender, topic, request and the first 500 characters of the message. |

Example sheet row:

| timestamp | name | email | topic | request | category | raw_message | parse_ok | parse_error |
|---|---|---|---|---|---|---|---|---|
| 2026-12-14T21:26:52+04:00 | Nino Beridze | nino@example.com | Production checkout returning 500 errors | Asks for urgent help because customers cannot pay… | urgent | Our production checkout… | TRUE | |

## Repo layout

```
docker-compose.yml          n8n with a persistent volume, TZ Asia/Tbilisi, bound to 127.0.0.1
.env.example                template for .env (git-ignored)
workflows/inbox-triage.json sanitized workflow export: no credentials, no personal IDs
code/parse-claude-output.js the Code node's source, version-controlled
scripts/send.sh             send a test payload to the test or production webhook
scripts/export-workflow.sh  export from n8n, sanitize, and refuse if anything secret-shaped remains
scripts/sanitize-workflow.js
test/payloads/              urgent.json, normal.json, spam.json
docs/screenshots/
```

## Run it locally

**Requirements:** Docker with Compose, plus a Claude Console API key, a Google Cloud project (Sheets + Drive APIs enabled) and a Telegram bot from @BotFather.

1. **Start n8n**
   ```bash
   cp .env.example .env
   sed -i '' "s/^N8N_ENCRYPTION_KEY=.*/N8N_ENCRYPTION_KEY=$(openssl rand -hex 32)/" .env   # macOS sed; on Linux drop the ''
   docker compose up -d
   ```
   Open http://localhost:5678 and create the owner account.
   Keep `N8N_ENCRYPTION_KEY` safe: it encrypts every stored credential.

2. **Create credentials** in n8n (`+` → Credential):
   - **Anthropic**: API key from platform.claude.com → API keys → *Somewhere else*.
   - **Google Sheets OAuth2 API**: a Web application OAuth client with redirect URI
     `http://localhost:5678/rest/oauth2-credential/callback`, and yourself added as a test user.
   - **Telegram API**: bot token from @BotFather.

3. **Create the sheet.** Make a Google Sheet with this header row:
   `timestamp | name | email | topic | request | category | raw_message | parse_ok | parse_error`

4. **Import the workflow.** Go to Overview → Create workflow → ⋯ → *Import from File* → `workflows/inbox-triage.json`. Then:
   - select your credential on the Anthropic, Google Sheets and Telegram nodes
   - Google Sheets node: pick your document (replaces `YOUR_GOOGLE_SHEET_ID`)
   - Telegram node: set your chat ID (replaces `YOUR_TELEGRAM_CHAT_ID`; get it from
     `https://api.telegram.org/bot<TOKEN>/getUpdates` after messaging your bot)

5. **Test.** In the editor, click *Execute workflow*, then:
   ```bash
   scripts/send.sh urgent    # → row in sheet + Telegram alert
   scripts/send.sh normal    # → row only
   scripts/send.sh spam      # → row only
   ```
   Activate or publish the workflow and use the production URL: `scripts/send.sh urgent prod`.

6. **Export after changes**
   ```bash
   scripts/export-workflow.sh
   ```

## Screenshots

| | |
|---|---|
| ![Workflow canvas](docs/screenshots/workflow.png) | ![Telegram alert](docs/screenshots/telegram-alert.png) |
| Workflow canvas | Telegram alert for an urgent message |
| ![Google Sheet](docs/screenshots/sheet.png) | ![Execution log](docs/screenshots/executions.png) |
| Rows logged in Google Sheets | Executions list in n8n |

<!-- TODO: add the four PNGs to docs/screenshots/ (crop out chat IDs, emails, sheet URLs) -->

## Security notes

- No secrets in git: `.env` is ignored, credentials live encrypted in n8n's database, and the
  exported workflow has credential references and personal IDs stripped (the export script fails if any remain).
- The editor is bound to `127.0.0.1`.
- The webhook has no auth yet. Before exposing it publicly, add *Header Auth* on the Webhook node.
- Message content is untrusted input to the LLM: it's delimited in the prompt, the model is told not to follow
  instructions inside it, and its output is validated against an allow-list before anything acts on it.

## What I learned

<!-- Draft from building this; edit it into your own words. -->

- **n8n's mental model maps well onto backend code.** A Webhook trigger is a hosted route handler, nodes are
  functions in a pipeline, and *items* (arrays of JSON objects) are the data passed between them.
  Each node runs once per item.
- **Test URL vs production URL.** `/webhook-test/...` only listens after *Execute workflow* and catches one
  request; `/webhook/...` needs the workflow to be active. Most "404 not registered" errors are this.
- **Expressions are template strings, and whitespace counts.** A trailing newline after `}}` turned `true`
  into the string `"true "` and silently sent every urgent message down the IF's false branch. The
  expression preview and strict type checking caught it.
- **Never trust LLM output to be valid.** Asking for "JSON only" isn't enough. A Code node that parses
  tolerantly, validates against an allow-list, and *falls back instead of throwing* makes the workflow
  reliable, and routing parse failures to a human means nothing gets silently lost.
- **Referencing nodes by name** (`$('Parse & validate').item.json`) is more robust than reading whatever the
  previous node echoed back (Google Sheets can return values as strings).
- **API details move.** The newer Claude model rejected `temperature`, so consistency comes from the
  prompt plus validation, not sampling settings.
- **Credentials are separate from workflows.** Exports only hold credential references, but they still
  contain instance IDs, chat IDs and sheet IDs, so I sanitize exports with a script.
- **Google OAuth in testing mode** needs you added as a test user, and refresh tokens expire after 7 days.

## Built with

n8n 3.5 (self-hosted, Docker) · Claude Haiku 5.5 via the Anthropic API · Google Sheets API · Telegram Bot API
