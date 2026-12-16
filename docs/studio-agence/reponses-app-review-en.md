# Réponses App Review — à copier (anglais recommandé)

## App description / use case
**Studio Agence — AI agents for Instagram customer support & sales for small businesses.**
Businesses connect their own Instagram professional account; our agents answer direct messages and comments, qualify leads, and hand over to a human when needed.

## Permission justifications

### instagram_basic
Studio Agence is an AI automation agency. Businesses connect their own Instagram professional account through our Unified Login flow so our agents can provide customer support and sales assistance on their behalf. We use instagram_basic to identify the connected Instagram professional account (ID, username, profile name), display which account is connected in the onboarding/connection screen, retrieve the list of Instagram accounts the client has shared with our app, and associate incoming messages/comments with the correct business account. We do not use this permission to scrape profiles, build audiences, or access accounts the client has not explicitly connected.

### instagram_manage_messages
We use instagram_manage_messages to receive Instagram direct messages sent to the connected business account via webhooks, answer customer questions about products, prices, delivery and availability, confirm orders or appointments, and hand the conversation over to a human when needed. Replies are generated from the business's own knowledge base and rules; every message is stored in the client's isolated workspace for follow-up and quality control. We do not send unsolicited bulk messages, and we do not read messages of accounts that have not connected to the app.

### instagram_manage_comments
We use instagram_manage_comments to receive new comments on the connected business account's posts and Reels through webhooks, reply publicly with short helpful answers (for example product availability, price, delivery), and invite the person to continue in direct message when the request needs personal details or a transaction. Comments are logged in the client's workspace so the business can follow up and measure engagement. We do not post automated comments on third-party accounts and we do not use comments for advertising retargeting.

## Data use / storage / sharing
**How we use Instagram data:** respond to customer messages and comments in real time, qualify leads, store conversation history in the client's isolated workspace, allow human follow-up, measure service quality. No advertising, no data sale, no profiling of third parties.

**Stored data:** messages, comments, sender IDs, account ID/username, tokens. Stored server-side in Supabase, isolated per client, encrypted in transit; conversations retained 12 months (tokens until revoked/deletion).

**Processors:** Meta Platforms, Supabase, n8n (self-hosted), DeepSeek and Google Gemini (AI reply generation), Resend (transactional email), Contabo/Caddy (hosting). No sale or rental of data. No advertising use.

**Deletion:** Yes — callback https://e-booklive.offboard-hub.com/meta/data-deletion (tested); instructions https://e-booklive.offboard-hub.com/meta/data-deletion-instructions; status https://e-booklive.offboard-hub.com/meta/data-deletion-status; email/WhatsApp. Deletion within 30 days.

**Audience:** businesses and professionals, 18+. Not directed to minors.

## Test instructions (reviewer)
Paste the English block from section 2.6 of the kit (or below):

App: Studio Agence — AI agents for Instagram customer support and sales.
Website: https://e-booklive.offboard-hub.com/studio-agence
Connection page: https://e-booklive.offboard-hub.com/meta/connect?mode=unified&tenant_slug=demo-app-review&agent_key=instagram_dm
Privacy policy: https://e-booklive.offboard-hub.com/confidentialite
Terms: https://e-booklive.offboard-hub.com/cgv
Data deletion: https://e-booklive.offboard-hub.com/meta/data-deletion-instructions

How to test:
1. Open the connection page and sign in with the Instagram professional test account provided in the test credentials field (or your own Instagram professional account).
2. Select the business portfolio and the Instagram account, approve the requested permissions (instagram_basic, instagram_manage_messages, instagram_manage_comments).
3. Send a direct message to the connected account from another Instagram account, for example: “Bonjour, je voudrais commander deux savons et une huile, livraison à Dakar ?”. The agent replies with product/price/delivery information and captures the lead.
4. Comment “Prix ?” on one of the account’s posts; the agent replies publicly and invites the customer to continue in DM.
5. Visit the data deletion instructions page to see how to request deletion; the Meta callback is https://e-booklive.offboard-hub.com/meta/data-deletion.

Notes: Instagram professional account required; no advertising features; no data sale; conversations stored in the client’s isolated workspace; human handover available. A screencast of this exact flow is attached.

## Test credentials
> À remplir uniquement dans le champ sécurisé du formulaire App Review :
> - Instagram test account: `@studioagence.test` / [mot de passe]
> - Ajouté comme **Instagram Tester** et invitation acceptée.
> Ne jamais mettre le mot de passe dans le screencast, un document ou le chat.


---

## WhatsApp — à ajouter dans la même App Review

### whatsapp_business_messaging
Studio Agence is an AI automation agency. Businesses connect their own WhatsApp Business account (or use our demo business line) so our agents can answer customer questions, share product information, confirm cash-on-delivery orders and book appointments. We use whatsapp_business_messaging to receive inbound WhatsApp messages via webhooks and send replies generated from the business's own knowledge base and rules. The agent replies only to customer-initiated conversations, never sends unsolicited bulk messages, and hands the conversation to a human when the customer asks for one or when the request is sensitive (refund, complaint, personal data). Messages are stored in the client's isolated workspace for follow-up and quality control. We do not use WhatsApp for advertising or for contacting people who have not messaged the business first.

### whatsapp_business_management
We use whatsapp_business_management to identify the connected WhatsApp Business Account and phone number, check their verification and quality status, manage the webhook subscription for the connected account, and read the approved message templates that the business chooses to use. This lets us display the connected number in the onboarding screen and ensure the agent is only replying from the business's own number. We do not access businesses or numbers that have not connected to our app, and we do not modify templates without the client's instruction.

### WhatsApp — test instructions (reviewer)
WhatsApp demo number: +212 691 601 509 (verified business name: e-booklive; quality: GREEN; mode: LIVE).
Send a WhatsApp message from your phone to this number, for example: “Bonjour, je voudrais des informations sur Studio Agence”. The assistant replies in French or Darija with information about the Studio Agence AI agents. Ask “Quels sont vos tarifs ?” to receive the available packs, and “Je veux parler à un humain” to see the human handover. The agent only responds to inbound conversations; it does not send unsolicited messages and does not use templates at this stage. Data deletion instructions: https://e-booklive.offboard-hub.com/meta/data-deletion-instructions.

### WhatsApp — notes
- Business-initiated messages: not used at launch; only customer-initiated conversations; approved templates + opt-in required if added later.
- Opt-out: STOP / arrêter / ne plus écrire → acknowledged, no further messages, opt-out logged.
- No advertising, no bulk campaigns, no data sale.
