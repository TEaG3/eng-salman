# MIDAD AI workflow setup

This feature branch connects the existing Canvix/Midad AI design agent with project-based template recommendations and a sourced research-report mode.

## What the editor provides

- **Write and edit:** the unified AI assistant can create and revise copy and text elements on the current design. The Magic Write route returns three copy options in the language of the prompt.
- **Generate images:** the existing image-generation slot and canvas image action remain the generation path. Configure an image-capable provider in the existing AI settings.
- **Review and report on a design:** the assistant's review mode inspects the current canvas and reports grounded findings without editing it.
- **Choose a template:** the Templates panel ranks the built-in catalogue using project type, subject words and aspect ratio. A configured text model can rerank only the local candidates. Applying a result remains a user action.
- **Research reports:** the report panel searches the web, asks the text model to write an Arabic report, and returns source links. It does not claim to be exhaustive and asks the model to distinguish evidence from recommendations.

## Required server secrets

Set secrets on the isolated preview Worker before testing credential saves or web research. Do not place values in source files, GitHub commits, client-side environment variables, or chat messages.

### AI_CREDENTIALS_ENCRYPTION_KEY

Required before saving new provider or stock-service credentials.

- Supply 32 cryptographically random bytes, represented as exactly 64 hexadecimal characters (or base64 for exactly 32 bytes).
- Add it as a Cloudflare Worker secret named `AI_CREDENTIALS_ENCRYPTION_KEY`.
- Keep the exact same value across every Worker instance that reads the same database.
- Back it up in a secure secrets manager. Losing or changing this key makes credentials encrypted with it unreadable; there is no automatic key-rotation facility yet.
- Existing plaintext credentials remain readable for compatibility and are re-encrypted lazily when read after this secret is configured. New credentials are written encrypted using AES-256-GCM.

The encryption key is server-only. It is never returned by a route or included in application data sent to the browser.

### TAVILY_API_KEY

Required for the live web-search step in Research Reports.

- Add it as a Cloudflare Worker secret named `TAVILY_API_KEY`.
- The report route uses Tavily Search with a basic search and a limited result set; it does not fetch arbitrary source URLs itself.
- A text-capable provider must also be configured in the existing text slot to write the report.

## Provider configuration

Use the existing Admin → AI & models page or Profile → AI providers. Configure the text slot for Arabic copy, planning, template reranking and reports. Configure the image slot for image generation. Existing multi-provider support remains in place; the app does not silently switch to paid models or claim that a provider is free.

The encryption secret must be configured before saving credentials through either admin or profile settings. If it is absent, new credential writes fail rather than storing another plaintext key.

## Safety and deployment

- The AI agent uses the current editor action-approval and undo paths.
- Template suggestions never auto-apply.
- Research inputs are explicit user-entered queries; the current design and private project content are not automatically sent to web search.
- Keep this feature branch and preview Worker isolated. Do not merge to the production branch or deploy the production Worker as part of this work.
