# Project architecture

- Keep moderation hierarchy in `chat-rules` for UI decisions and enforce the same rules in database triggers; browser controls are not an authorization boundary.
- Outside add-ons are validated declarative JSON command templates, never evaluated JavaScript; this prevents installed packs from accessing sessions or conversations.
- Scheduled delivery runs as a database job and rechecks posting permissions at delivery; closing the app must not cancel delivery or bypass moderation.
- Community discussion uses posts and a separate reply table with derived vote totals; ordinary chat messages remain separate.
- Each content route supplies its own metadata through `routeHead`; root metadata is not a substitute for shareable page descriptions.
- Full profile reads require ownership, administration, a shared conversation/space, or visible site-forum authorship; unrelated username discovery uses the bounded directory function exposing only names and avatars to prevent full-profile enumeration.
