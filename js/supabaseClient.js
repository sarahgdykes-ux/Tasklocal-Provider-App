// Supabase client bootstrap for the TaskLocal Provider App.
//
// SUPABASE_URL / SUPABASE_ANON_KEY are safe to ship in client-side code —
// the anon/publishable key only grants what Row Level Security policies on
// the database explicitly allow (see supabase/migrations/). Never put the
// service_role / management (sbp_...) key in this file or anywhere in the
// browser bundle.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const SUPABASE_URL = "https://bikimbnqtvbqzprfgzfj.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_C5VQy9h0OV5LSSCsKqoneQ_R3RaN59S";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
