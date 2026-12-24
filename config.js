// เปลี่ยนค่า SUPABASE_ANON_KEY เป็นคีย์ anon public ของโปรเจกต์คุณ
const SUPABASE_URL = 'https://tsugezvkqwaipywvbrdj.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_ngQHO7Ln1JffBrWc05hRSA_wH-o2xd_';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);