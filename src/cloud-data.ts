import { decryptJson, decryptText, encryptJson, encryptText } from './crypto'
import { supabase } from './supabase'
import type { EncryptedEntryRow, Entry, VaultRow } from './types'

function client() {
  if (!supabase) throw new Error('Supabaseの設定がありません。READMEの公開設定を確認してください。')
  return supabase
}

export async function readVault(userId: string) {
  const { data, error } = await client()
    .from('wellnote_vault')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error(`暗号化設定を読み込めませんでした: ${error.message}`)
  return data as VaultRow | null
}

export async function createVault(vault: VaultRow) {
  const { error } = await client().from('wellnote_vault').insert(vault)
  if (error) throw new Error(`暗号化設定を保存できませんでした: ${error.message}`)
}

export async function updateVault(
  userId: string,
  changes: Partial<Omit<VaultRow, 'user_id'>>,
) {
  const { data, error } = await client()
    .from('wellnote_vault')
    .update({ ...changes, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .select('user_id')
    .maybeSingle()
  if (error) throw new Error(`暗号化設定を更新できませんでした: ${error.message}`)
  if (!data) throw new Error('暗号化設定が見つからず、更新を適用できませんでした。')
}

export async function setEncryptedApiKey(userId: string, key: CryptoKey, apiKey: string) {
  const encrypted = await encryptText(apiKey, key, `${userId}:openai-api-key`)
  await updateVault(userId, {
    openai_key_iv: encrypted.iv,
    openai_key_ciphertext: encrypted.ciphertext,
  })
  return encrypted
}

export async function getDecryptedApiKey(userId: string, key: CryptoKey, vault: VaultRow) {
  if (!vault.openai_key_iv || !vault.openai_key_ciphertext) return null
  return decryptText(
    { iv: vault.openai_key_iv, ciphertext: vault.openai_key_ciphertext },
    key,
    `${userId}:openai-api-key`,
  )
}

export async function uploadPendingEntries(
  userId: string,
  key: CryptoKey,
  pendingUpserts: Entry[],
  pendingDeletes: string[],
) {
  if (pendingUpserts.length > 0) {
    const rows: EncryptedEntryRow[] = await Promise.all(
      pendingUpserts.map(async (entry) => {
        const encrypted = await encryptJson(entry, key, `${userId}:entry:${entry.id}`)
        return {
          id: entry.id,
          user_id: userId,
          iv: encrypted.iv,
          ciphertext: encrypted.ciphertext,
          updated_at: new Date().toISOString(),
        }
      }),
    )
    const { error } = await client()
      .from('wellnote_entries')
      .upsert(rows, { onConflict: 'user_id,id' })
    if (error) throw new Error(`記録を同期できませんでした: ${error.message}`)
  }

  if (pendingDeletes.length > 0) {
    const { error } = await client()
      .from('wellnote_entries')
      .delete()
      .eq('user_id', userId)
      .in('id', pendingDeletes)
    if (error) throw new Error(`削除した記録を同期できませんでした: ${error.message}`)
  }
}

export async function fetchDecryptedEntries(userId: string, key: CryptoKey) {
  const { data, error } = await client()
    .from('wellnote_entries')
    .select('*')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
  if (error) throw new Error(`記録を同期できませんでした: ${error.message}`)

  return Promise.all(
    (data as EncryptedEntryRow[]).map(async (row) => {
      const entry = await decryptJson<Entry>(
        { iv: row.iv, ciphertext: row.ciphertext },
        key,
        `${userId}:entry:${row.id}`,
      )
      if (entry.id !== row.id) throw new Error('同期した記録のIDが一致しません。')
      return entry
    }),
  )
}
