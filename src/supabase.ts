import { createClient } from '@supabase/supabase-js'
import type { EncryptedEntryRow, VaultRow } from './types'

type WellnoteDatabase = {
  public: {
    Tables: {
      wellnote_entries: {
        Row: EncryptedEntryRow
        Insert: EncryptedEntryRow
        Update: Partial<EncryptedEntryRow>
        Relationships: []
      }
      wellnote_vault: {
        Row: VaultRow
        Insert: VaultRow
        Update: Partial<VaultRow>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey)

export const supabase = isSupabaseConfigured
  ? createClient<WellnoteDatabase>(supabaseUrl, supabaseKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })
  : null
