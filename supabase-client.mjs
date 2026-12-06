import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
  || "https://wjlwnnpkghvwyuotnnyw.supabase.co";
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_ANON_KEY
  || "sb_publishable_Rwm7Kb0TabYE3Yz77rc0Cw__HZSwPMI";

export const supabase = createClient(supabaseUrl, supabasePublishableKey);
