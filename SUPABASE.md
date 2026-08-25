# Supabase Integration

This app is wired to the shared TaskLocal Supabase project:
- Project URL: `https://bikimbnqtvbqzprfgzfj.supabase.co`
- Client uses the **publishable/anon key** only (`js/supabaseClient.js`). Never put the
  service_role or `sbp_...` management token in client code.

## What was added (additive-only migration)
See `supabase/migrations/20260825190000_provider_app_schema.sql`. It does **not**
touch any table/column/policy owned by the other 3 TaskLocal products sharing
this database (Customer App, Matching Chatbot, Trust & Safety Dashboard).

1. **`public.providers`** (new table) — links a Supabase Auth user (`user_id`)
   to a `provider_id` (format `prov_XXXXX`), with `display_name`, `email`, `bio`.
   RLS: anyone can read, only the owning auth user can insert/update their own row.
2. **`public."Listings"`** — added owner-scoped `UPDATE`/`DELETE`/`INSERT` policies
   (the pre-existing `listings_select_anon` / `listings_insert_anon` policies were
   left untouched for backward compatibility with other products' scripts).
3. **`public.trust_safety`** — added a `SELECT` policy (RLS was already ON with
   **zero** policies, meaning no one could read reviews/flags via the REST API).
   Needed so the Provider App can show reviews and compute earnings.

## App flow → Supabase mapping
| Flow step | Table(s) | Notes |
|---|---|---|
| Provider signs in | `auth.users` (Supabase Auth) | email/password sign up + sign in |
| Provider profile | `public.providers` | auto-created on first sign-in with a generated `prov_XXXXX` id |
| Set services | `public."Listings"` | CRUD scoped to the signed-in provider's `provider_id` |
| Set availability | `public."Listings".availability_slots` (jsonb) | array of ISO-8601 datetimes, edited inline on the listing form |
| Receive service request | `public."Bookings"` | rows with `booking_status = 'pending'` for the provider's listings |
| Accept / decline | `public."Bookings".booking_status` | updated to `confirmed` / `declined` |
| Complete job | `public."Bookings".booking_status` | updated to `completed` |
| Review / earnings | `public.trust_safety` + completed `Bookings.total_cost` | average `rating`, sum of completed job costs |

## Local development
Open `index.html` via any static file server (e.g. `python3 -m http.server 8080`).
No build step is required — the app uses native ES modules and loads the
Supabase JS client from `https://esm.sh/@supabase/supabase-js@2`.
