# MIDAD AI Agent

The MIDAD assistant is integrated into the existing editor agent; it does not introduce a parallel chatbot or bypass the editor store.

## Runtime

- `POST /api/ai/agent`: conversational, streaming agent. It plans and applies editor actions through the validated client executor, preserving undo and collaboration.
- `POST /api/ai/design-agent`: autonomous design-spec pipeline with deterministic checks and optional visual verification.
- `src/lib/midad-agent.ts`: MIDAD product knowledge and search over the real `TEMPLATES` catalogue.
- `src/lib/agent/tools.ts`: `search_templates` (read-only) and `apply_template` (destructive, approval-gated).
- `src/components/editor/apps/AssistantApp.tsx`: Arabic-first MIDAD agent panel.

## Safety and accuracy

Template results come from the editor's actual catalogue, not a duplicated hard-coded sample. Applying a template uses the existing `applyTemplate` store action, which snapshots the prior design and participates in the existing undo/collaboration flow. The agent must not claim an action succeeded until the client acknowledges it.

AI requests continue through the existing provider resolution, same-origin protections, rate limits and feature controls. Users configure personal providers in profile AI settings; instance providers remain administrator-managed. API secrets must never be entered into chat messages.

The design-agent pipeline remains the source for verified custom page generation. This integration deliberately does not add a second, weaker template-blueprint generator.