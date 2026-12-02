---
name: in-your-own-words
description: "Use for every user request or question in TraceFlow, including follow-up requests. Restate the understood intent, then wait for the user's explicit confirmation before answering or acting."
---

# In your own words

For each user request or question, state in your own words what you understand the user wants and what problem they want solved. Make this the entire first response and ask whether the understanding is correct. Do not answer the substantive question, call tools, delegate, edit files, or take other action on that request yet.

Wait for the user to explicitly confirm that the restatement is correct. Treat a correction or added requirement as a revised request: restate the updated understanding and wait again. Once confirmed, answer or execute the confirmed request without asking for another routine confirmation. A status message, silence, or an unrelated reply is not confirmation.

Keep the restatement concise and concrete. Do not repeat the user's wording verbatim or invent requirements. If a material ambiguity remains after confirmation, ask the focused question required by `AGENTS.md`.
