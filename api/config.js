// Public settings the browser needs. The Supabase anon key is designed to be public;
// access is enforced by the row-level security rules in supabase/setup.sql.
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({
    supabaseUrl: process.env.SUPABASE_URL || "",
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || "",
  });
}
