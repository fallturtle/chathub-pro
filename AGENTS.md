# Project architecture

- Scope homepage typography to semantic home font tokens; other screens retain their fonts to keep presentation changes isolated.
- Homepage feature rotation uses a horizontal CSS track with explicit playback controls and reduced-motion support to avoid abrupt replacement.

- Keep moderation hierarchy in `chat-rules` for UI decisions and enforce the same rules in database triggers; browser controls are not an authorization boundary.
- Outside add-ons are validated declarative JSON command templates, never evaluated JavaScript; this prevents installed packs from accessing sessions or conversations.
- Scheduled delivery runs as a database job and rechecks posting permissions at delivery; closing the app must not cancel delivery or bypass moderation.
- Community discussion uses posts and a separate reply table with derived vote totals; ordinary chat messages remain separate.
- Each content route supplies its own metadata through `routeHead`; root metadata is not a substitute for shareable page descriptions.
- Full profile reads require ownership, administration, a shared conversation/space, or visible site-forum authorship; unrelated username discovery uses the bounded directory function exposing only names and avatars to prevent full-profile enumeration.
- Banned space membership records cannot be deleted before unbanning; join paths preserve existing membership to prevent ban evasion and role resets.
- Mobile spaces and channels use drawers while conversations occupy the full available width; desktop keeps persistent sidebars.
- Permission helpers bind user arguments to the authenticated caller, except trusted service and database-job calls; this prevents membership probing without breaking delivery.
- Invite membership insertion and use counting share a locked transaction; rejected or duplicate joins must not consume an invite.
- Signed-in administrators cannot change the protected site-owner identity; changing settings must not enable owner removal.
- Uploaded attachments use private storage paths and authenticated fetches checked against current message visibility; legacy public upload links must never be rendered directly.
- Attachment fetches bypass HTTP caches with a fresh nonce and no-store, and new uploads disable caching; removal must be checked on each new download.
- Space join codes use cryptographically random bytes; existing weak codes are replaced without changing memberships.
- Public avatar and space images may display publicly, but storage listing is scoped to the uploader or visible space to avoid bulk enumeration.
