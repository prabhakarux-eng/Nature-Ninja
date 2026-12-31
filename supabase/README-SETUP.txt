NATURE NINJA — SUPABASE ORDER CHECKOUT SETUP

FILES
1. schema.sql — creates the orders table and access rules.
2. supabase/functions/create-order/index.ts — server-side order validation and insert.
3. supabase/config.toml — configures the public guest-checkout Edge Function.
4. NatureNinjaFrontend_Supabase_WhatsApp.html — modified complete frontend (provided separately).

STEP 1 — CREATE A SUPABASE PROJECT
1. Go to https://supabase.com/ and create an account/project.
2. Choose a strong database password and save it securely.
3. Wait for the project to finish provisioning.
4. Open Project Settings > API. Copy the Project URL and the legacy anon/public key (or use the publishable key if your Edge Function gateway configuration supports it).
5. Open Project Settings > API Keys / JWT Keys and locate the service_role secret key. Do NOT put this key in the HTML, GitHub, a public file, or a browser setting.

STEP 2 — CREATE THE DATABASE TABLE
1. In the Supabase project, open SQL Editor > New query.
2. Paste the complete contents of schema.sql.
3. Click Run.
4. Open Table Editor and confirm public.orders exists.

STEP 3 — INSTALL SUPABASE CLI
Install the Supabase CLI using the official instructions: https://supabase.com/docs/guides/cli
Install and sign in, then open a terminal in the folder containing the supabase/ directory.
Run:
  supabase login
  supabase link --project-ref YOUR_PROJECT_REF

STEP 4 — ADD THE SERVER SECRET
In the terminal, set the service-role key as an Edge Function secret:
  supabase secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_SECRET
SUPABASE_URL is normally provided automatically to hosted Edge Functions. If your environment does not provide it, set it too:
  supabase secrets set SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
Never share the service-role secret with anyone or paste it into frontend code.

STEP 5 — DEPLOY THE EDGE FUNCTION
From the folder containing supabase/ run:
  supabase functions deploy create-order --no-verify-jwt
The config.toml also sets verify_jwt=false for guest checkout. This endpoint is public by design; its server-side validation and secret key protection are essential. Before a high-volume launch, add rate limiting and bot protection (for example, CAPTCHA / Turnstile).

STEP 6 — CONFIGURE THE FRONTEND
Open NatureNinjaFrontend_Supabase_WhatsApp.html in a code editor.
Find this exact configuration near the checkout code:
  const sp=(e,t,ref)=>... ,kc="https://YOUR_PROJECT_REF.supabase.co/functions/v1/create-order",ap="PASTE_SUPABASE_ANON_KEY",cp=...
Replace YOUR_PROJECT_REF with your Supabase project reference and PASTE_SUPABASE_ANON_KEY with your public anon/publishable key. Do not use the service_role key here.

The deployed website must be served from https://natureninja.in or https://www.natureninja.in. If you test from another local development origin, add that exact origin to allowedOrigins and update Access-Control-Allow-Origin in index.ts, then redeploy.

STEP 7 — TEST BEFORE ACCEPTING REAL ORDERS
1. Serve the HTML through a local web server (not by double-clicking file://).
2. Add one book to cart and submit test shipping details.
3. Confirm a row appears in Supabase > Table Editor > orders.
4. Confirm WhatsApp opens with the order reference, book, quantities, total and delivery address prefilled.
5. Confirm the customer still has to press Send in WhatsApp.
6. Test an invalid phone/PIN, empty cart, Supabase outage, and repeated click.
7. Confirm anonymous visitors cannot read orders. Do not create an anon SELECT policy.
8. Delete test customer records before launch.

CHECK IMPORTANT BUSINESS DETAILS
- Edge Function price allowlist currently matches the frontend's two books: book-one and book-two at ₹799 each.
- Gift wrapping is ₹25; shipping is shown as included.
- If book IDs, titles or prices change, update BOTH the Edge Function BOOKS map and the frontend catalogue.
- The Edge Function recalculates prices on the server and ignores browser-submitted totals.
- Orders are stored with status New. Admin order viewing requires an authenticated Supabase user and the select policy in schema.sql. Set up your admin Auth account before building/using an admin dashboard.
