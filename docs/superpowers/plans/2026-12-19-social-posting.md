# Social posting — a store's pieces on its Instagram (then its Facebook Page)

Eddy, 2026-12-19 (his own spec, emailed "Instagram auto-post spec for Armando";
then: "rewrite the plan as what it should be and start the build"). This is
that spec rewritten for Sol: built here, on Sol's rules. In code it is
`social` (never `instagram_*` tables — Facebook is the second channel kind).

Status: S1 (connect, patches/0335) and S2 (post photos, patches/0336) BUILT 2026-12-19 — CLAUDE.md rule 91. NEITHER has run against Meta yet (no Meta app existed). Changes from the text below: the photo link is SIGNED (HMAC, 15 minutes) instead of a stored token; the email to the owner on "needs reconnect" is not built. S4 (Admin > Instagram, Sol's own accounts + posts: photos and a caption, now or scheduled; no inventory; patches/0337) BUILT 2026-12-19 on the same queue and job — also never run against Meta. S3, S5, S6 not built. Decisions D1–D6 at the end;
S1 is built on the recommended answers.

## Goal

Each Sol store connects its OWN Instagram professional account. A piece in
inventory can be published there as a post (one photo), a carousel (2–10
photos) or a reel. Sol's own marketing accounts post from the Admin console.
Facebook Pages come next as a second destination, each one optional per store.

## What Meta's docs say (read 2026-12-19 — they differ from the emailed spec)

New Meta apps can only use **Instagram API with Unified Login**. Source pages:
`developers.facebook.com/documentation/instagram-platform/…` (overview,
instagram-api-with-unified-login/{get-started,authentication,permissions},
content-publishing, instagram-graph-api/reference/ig-user/{media,content_publishing_limit}).

- **Login**: `https://www.facebook.com/dialog/oauth` with `client_id` (the
  META app id, not an Instagram app id), `config_id` (a configuration made in
  the App Dashboard — it REPLACES `scope`), `redirect_uri`, `response_type=code`.
- **Code → token**: `GET https://graph.facebook.com/v27.0/oauth/access_token`
  (`client_id`, `client_secret`, `code`). The token is a **business
  integration system-user token**; its lifetime is set on the configuration
  (never, or 60 days). There is NO refresh call like the old Instagram Login.
- **Permissions**: `instagram_basic`, `instagram_content_publish` (the
  `instagram_business_*` names in the spec are the OLD login's).
- **Which account**: `GET /me/assigned_instagram_accounts?fields=id,username`
  (the store may share several); details `GET /<IG_ID>?fields=username,profile_picture_url,name`.
- **Publishing** on `graph.facebook.com/v27.0`: `POST /<IG_ID>/media`
  (`image_url` + `caption`; carousel items `is_carousel_item=true`, parent
  `media_type=CAROUSEL` + `children`; reel `media_type=REELS` + `video_url`),
  `GET /<CONTAINER>?fields=status_code` (EXPIRED | ERROR | FINISHED |
  IN_PROGRESS | PUBLISHED; poll about once a minute, at most 5 minutes),
  `POST /<IG_ID>/media_publish` (`creation_id`).
- **Images**: JPEG only, ≤ 8 MB, aspect 4:5 … 1.91:1, width 320–1440, sRGB.
  Caption ≤ 2,200 characters, ≤ 30 hashtags. Carousel ≤ 20 items (Sol uses 10).
- **Limit**: the pages disagree (100 / 50 posts per 24 h; 50 containers).
  `GET /<IG_ID>/content_publishing_limit?fields=quota_usage,config` gives the
  account's real number. Sol enforces 50 and reads that endpoint.
- **Access**: Standard = accounts with a role on the app (Eddy's own).
  Any other store needs Advanced Access = App Review + Business Verification,
  and the app in Live mode.
- NOT confirmed by those pages (check when building the step that needs it):
  that the dialog echoes `state` (standard for this dialog; S1 requires it),
  `redirect_uri` on the code exchange (S1 sends it), the `permalink` field of
  a published media, the deauthorize / data-deletion callbacks.

## How it fits Sol (what the spec left to "follow the patterns")

- **Rule 17**: Sol's OWN Meta app, owned by the company that runs Sol (D1).
  Vercel: `META_APP_ID`, `META_APP_SECRET`, `META_IG_CONFIG_ID` (server only).
  Unset = the screen says "Not set up yet" and nothing is called (like Shopify).
- **Switch**: `tenants.has_social_posting` (Admin > Tenants > Modules, off by
  default; Eddy's Jewelers first). Every screen and action checks it.
- **Who**: connecting / disconnecting an account is OWNER / chain_admin, not a
  permission key (a login, like Websites and Shopify — rule 56). Posting is a
  key: `inventory.social_post` (manager + clerk); settings, approving the queue
  and cancelling are `inventory.social_manage` (manager). (The spec said
  owner / manager for everything.)
- **Tables** (RLS on, NO policy — service role after the check, rule 53):
  `social_channels` (a store's account at one network: kind `instagram` |
  `facebook_page`, account id / username / picture, status `pending` |
  `connected` | `needs_reconnect` | `disconnected`, `posting_on`); S2 adds
  `social_settings`, `social_posts`, `social_post_media`. Tokens ONLY in Vault
  (`social_token:<channel id>`), never a column, never to the browser.
- **What may be posted** is decided by the DATABASE (`social_item_postable`):
  available, not deleted, not held for an order, not a firearm, not hidden
  from sale, with at least one photo. Pawn collateral is not inventory, so it
  cannot be picked at all. Checked when a post is queued AND again when it is
  published (a piece that sold in between is cancelled, not posted).
- **Photos**: Sol's buckets are private (rule 12) and Meta must fetch a public
  JPEG. A post's photos are served by ONE route,
  `/api/social/media/<token>.jpg`: a random token per photo (only its SHA-256
  stored), valid only while that post is publishing; the route converts to
  JPEG, fits the width and pads to Instagram's aspect range with sharp. Never a
  public bucket, never the store's `/s/<slug>/img` route (it needs the online
  store on).
- **Publishing** is a queue the database owns, like the channel outbox (rule
  73): a row is CLAIMED before Meta is called, the container id is saved before
  publish (a retry never publishes twice), ONE live post per (channel, piece),
  the 50-a-day cap HOLDS the rest (never fails them). Cron
  `/api/cron/social-publish` every minute + a kick right after "Post now".
- **Captions** are built on the SERVER from the store's template
  (`{title} {metal} {karat} {weight} {price} {sku} {store_name} {store_phone}`
  + hashtags); the clerk may edit the text before it is queued. The store's
  language decides nothing here: the store writes its own template.
- **Audit**: connect, disconnect, every queue decision and every publish.
- **Assistant** (rule 67): guide `docs/user-guides/social-posting.md`, What's
  new per phase. No assistant lookup (the tables have no policy).
- Not in the data export's secrets (tokens are in Vault); `social_post_media`
  tokens are hashes. Not copied by `tenant_copy_setup` (an account is one store's).

## Phases

- **S1 — Connect Instagram (per store).** Patch: the switch, `social_channels`,
  guard. Settings → Instagram (`/settings/social`, owner / chain_admin, card in
  `SETTINGS_CARDS`): Connect → Meta → callback; several shared accounts = the
  owner picks one; card shows @username, picture, status; Disconnect (token
  removed). One Instagram account ↔ one Sol store. Daily job
  `social-channel-check` asks Meta for each connected account: a token Meta
  REFUSES = `needs_reconnect` (a failed read changes nothing). Admin switch.
- **S2 — Post photos from inventory.** `social_settings` (mode Ask each time |
  Queue for approval | Post automatically; caption template; include price;
  hashtags), `social_posts` + media, the publish job, the item page's "Post to
  Instagram" card with caption preview, the queue screen (waiting, posting,
  posted with link, failed with reason; approve / edit / cancel / retry), the
  two permission keys, owner email when an account needs reconnecting.
  "Post automatically" posts a NEW piece once it has a photo and a price.
- **S3 — Reels.** A 9:16 slideshow made on the server from the photos (title,
  price, store name), no music; or the store's own video when the piece has
  one. Needs a video encoder on Vercel — check ffmpeg's size / time limits
  before promising it (D5).
- **S4 — Admin → Sol's own pages.** Platform-owned channels (no store), a
  composer (photos / video, caption, post now or schedule), its own queue. Uses
  S2's job. Works on Standard Access (Eddy's own accounts) before app review.
  Needs a platform place for the token (Vault is per tenant today).
- **S5 — Facebook Page** as a second channel kind: `pages_show_list`,
  `pages_read_engagement`, `pages_manage_posts` (+ `publish_video`); a row per
  destination in the queue so one can fail alone; per-destination switch
  (`posting_on`). Check first whether Page permissions ride in the Unified
  Login configuration or need a second "Connect Facebook Page" button.
- **S6 — App review prep** (before any store that is not Eddy's): public
  privacy policy covering Instagram data (/privacy), data-deletion + deauthorize
  callbacks (signed_request), a demo store login for the reviewer, the screen
  recording, the permission descriptions, business verification. Eddy submits.

## Acceptance checks

- Switch off: no Instagram anywhere (settings card, item page, queue, routes).
- Env not set: "Not set up yet", no call to Meta.
- Connect at Eddy's Jewelers shows the right @username; a second Sol store
  cannot connect the same account.
- A token Meta refuses shows "Needs reconnect"; a network error does not.
- Disconnect removes the token and cancels that store's waiting posts.
- 1 photo = single post; 4 photos = carousel, main photo first; HEIC / PNG post
  (converted). A firearm, a held piece or a hidden piece cannot be posted, by
  any route. A piece that sold while queued is cancelled.
- A double click or a retry never posts twice. Post 51 in 24 hours waits.
- Every connect, disconnect and publish is in the audit log.

## Decisions for Eddy

- **D1 — Which company owns the Meta app** (business verification is on it).
  Recommended: the company that runs Sol; never Luna Azul's or RMS's app (rule 17).
- **D2 — Token lifetime** on the login configuration. Recommended: never
  expires (there is no refresh call); the daily check catches a removed app.
- **D3 — Who can post.** Recommended: managers + clerks post; managers approve
  the queue and change the settings; the owner connects.
- **D4 — Which plans include it / is it an add-on?** Built as a per-store
  switch, unbilled, until you decide (like the phone system).
- **D5 — Reels**: are slideshow reels worth the server cost, or only the
  store's own videos?
- **D6 — Post again**: may a piece already posted be posted a second time
  (price drop)? Recommended: yes, as a new post, only by hand.
