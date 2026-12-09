import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createKeyEnvelope,
  decryptText,
  encryptText,
  recoverAndResetPassword,
  unlockWithPassword,
} from '../src/crypto.ts'
import type { VaultRow } from '../src/types.ts'

test('data keys unlock with a password or recovery key and keep payloads encrypted', async () => {
  const userId = 'a90f356e-9faa-44ec-82c7-7246afc7496a'
  const password = 'correct-horse-battery'
  const { dataKey, recoveryKey, envelope } = await createKeyEnvelope(userId, password)
  const vault: VaultRow = {
    user_id: userId,
    ...envelope,
    openai_key_iv: null,
    openai_key_ciphertext: null,
    updated_at: new Date().toISOString(),
  }
  const plaintext = 'private wellness entry'
  const encrypted = await encryptText(plaintext, dataKey, `${userId}:test`)

  assert.equal(dataKey.extractable, false)
  assert.notEqual(encrypted.ciphertext, plaintext)
  assert.equal(await decryptText(encrypted, dataKey, `${userId}:test`), plaintext)
  assert.equal(await decryptText(encrypted, await unlockWithPassword(vault, password), `${userId}:test`), plaintext)
  await assert.rejects(() => unlockWithPassword(vault, 'incorrect-password'))
  await assert.rejects(() => recoverAndResetPassword(vault, 'invalid-key', 'new-correct-password'))
  await assert.rejects(() => recoverAndResetPassword(vault, 'A'.repeat(43), 'new-correct-password'))

  const recovered = await recoverAndResetPassword(vault, recoveryKey, 'new-correct-password')
  const resetVault: VaultRow = {
    ...vault,
    password_salt: recovered.password_salt,
    password_iv: recovered.password_iv,
    password_wrapped_key: recovered.password_wrapped_key,
  }
  assert.equal(await decryptText(encrypted, recovered.dataKey, `${userId}:test`), plaintext)
  assert.equal(await decryptText(encrypted, await unlockWithPassword(resetVault, 'new-correct-password'), `${userId}:test`), plaintext)
  await assert.rejects(() => unlockWithPassword(resetVault, password))
})

test('encrypted payloads cannot be moved between account contexts', async () => {
  const { dataKey } = await createKeyEnvelope('user-a', 'account-password')
  const encrypted = await encryptText('account data', dataKey, 'user-a:entry:1')

  await assert.rejects(() => decryptText(encrypted, dataKey, 'user-b:entry:1'))
})
