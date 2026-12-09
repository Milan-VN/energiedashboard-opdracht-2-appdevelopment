// db.js
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://cjxocdqewxwjtsucozse.supabase.co';
const SUPABASE_KEY = 'sb_publishable_RWEgnjFVUqZ22xefRJBZDg_RjxMf_Rl';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// SCHRIJVEN: één meting toevoegen
export async function bewaarMeting(sensor, waarde) {
  const { error } = await supabase
    .from('metingen')
    .insert({ sensor, waarde });

  if (error) throw error;
}

// LEZEN: laatste 20 metingen
export async function haalMetingen() {
  const { data, error } = await supabase
    .from('metingen')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) throw error;
  return data;
}

// REALTIME: functie uitvoeren bij elke nieuwe rij
export function luisterNaarNieuweMetingen(callback) {
  return supabase
    .channel('metingen-live')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'metingen' },
      (payload) => callback(payload.new)
    )
    .subscribe();
}