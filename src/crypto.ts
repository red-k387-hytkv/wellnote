import type { EncryptedPayload, VaultRow } from './types'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const pbkdf2Iterations = 310_000

function toBase64(bytes: Uint8Array) {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index])
  }
  return btoa(binary)
}

function fromBase64(value: string) {
  const binary = atob(value)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function toBase64Url(bytes: Uint8Array) {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromBase64Url(value: string) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  return fromBase64(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
}

function associatedData(value: string) {
  return encoder.encode(`wellnote:v1:${value}`)
}

function toArrayBuffer(value: Uint8Array) {
  const buffer = new ArrayBuffer(value.byteLength)
  new Uint8Array(buffer).set(value)
  return buffer
}

async function derivePasswordKey(password: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(password)),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: toArrayBuffer(salt), iterations: pbkdf2Iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function encryptBytes(value: Uint8Array, key: CryptoKey, context: string): Promise<EncryptedPayload> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(associatedData(context)),
    },
    key,
    toArrayBuffer(value),
  )
  return { iv: toBase64(new Uint8Array(iv)), ciphertext: toBase64(new Uint8Array(ciphertext)) }
}

async function decryptBytes(payload: EncryptedPayload, key: CryptoKey, context: string) {
  const decrypted = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(fromBase64(payload.iv)),
      additionalData: toArrayBuffer(associatedData(context)),
    },
    key,
    toArrayBuffer(fromBase64(payload.ciphertext)),
  )
  return new Uint8Array(decrypted)
}

async function wrapRawKeyWithPassword(rawKey: Uint8Array, password: string, userId: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const wrappingKey = await derivePasswordKey(password, salt)
  const wrapped = await encryptBytes(rawKey, wrappingKey, `${userId}:password-key`)
  return { salt: toBase64(salt), iv: wrapped.iv, ciphertext: wrapped.ciphertext }
}

async function importNonExtractableDataKey(rawKey: Uint8Array) {
  return crypto.subtle.importKey('raw', toArrayBuffer(rawKey), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function createKeyEnvelope(userId: string, password: string) {
  const rawKey = crypto.getRandomValues(new Uint8Array(32))
  const recoveryBytes = crypto.getRandomValues(new Uint8Array(32))
  const recoveryKey = toBase64Url(recoveryBytes)
  try {
    const dataKey = await importNonExtractableDataKey(rawKey)
    const passwordWrap = await wrapRawKeyWithPassword(rawKey, password, userId)
    const recoveryWrappingKey = await crypto.subtle.importKey(
      'raw',
      toArrayBuffer(recoveryBytes),
      { name: 'AES-GCM' },
      false,
      ['encrypt', 'decrypt'],
    )
    const recoveryWrap = await encryptBytes(rawKey, recoveryWrappingKey, `${userId}:recovery-key`)
    return {
      dataKey,
      recoveryKey,
      envelope: {
        password_salt: passwordWrap.salt,
        password_iv: passwordWrap.iv,
        password_wrapped_key: passwordWrap.ciphertext,
        recovery_iv: recoveryWrap.iv,
        recovery_wrapped_key: recoveryWrap.ciphertext,
      },
    }
  } finally {
    rawKey.fill(0)
    recoveryBytes.fill(0)
  }
}

export async function unlockWithPassword(vault: VaultRow, password: string) {
  const wrappingKey = await derivePasswordKey(password, fromBase64(vault.password_salt))
  const rawKey = await decryptBytes(
    { iv: vault.password_iv, ciphertext: vault.password_wrapped_key },
    wrappingKey,
    `${vault.user_id}:password-key`,
  )
  try {
    return await importNonExtractableDataKey(rawKey)
  } finally {
    rawKey.fill(0)
  }
}

export async function recoverAndResetPassword(
  vault: VaultRow,
  recoveryKey: string,
  newPassword: string,
) {
  const normalizedRecoveryKey = recoveryKey.trim()
  if (!/^[A-Za-z0-9_-]{43}$/.test(normalizedRecoveryKey)) {
    throw new Error('復旧キーの形式が正しくありません。')
  }
  const recoveryBytes = fromBase64Url(normalizedRecoveryKey)
  let rawKey: Uint8Array
  try {
    const recoveryWrappingKey = await crypto.subtle.importKey(
      'raw',
      toArrayBuffer(recoveryBytes),
      { name: 'AES-GCM' },
      false,
      ['decrypt'],
    )
    rawKey = await decryptBytes(
      { iv: vault.recovery_iv, ciphertext: vault.recovery_wrapped_key },
      recoveryWrappingKey,
      `${vault.user_id}:recovery-key`,
    )
  } catch {
    throw new Error('復旧キーが一致しないか、暗号化設定が壊れています。')
  } finally {
    recoveryBytes.fill(0)
  }
  try {
    const dataKey = await importNonExtractableDataKey(rawKey)
    const passwordWrap = await wrapRawKeyWithPassword(rawKey, newPassword, vault.user_id)
    return {
      dataKey,
      password_salt: passwordWrap.salt,
      password_iv: passwordWrap.iv,
      password_wrapped_key: passwordWrap.ciphertext,
    }
  } finally {
    rawKey.fill(0)
  }
}

export async function encryptText(value: string, key: CryptoKey, context: string) {
  return encryptBytes(encoder.encode(value), key, context)
}

export async function decryptText(payload: EncryptedPayload, key: CryptoKey, context: string) {
  return decoder.decode(await decryptBytes(payload, key, context))
}

export async function encryptJson(value: unknown, key: CryptoKey, context: string) {
  return encryptText(JSON.stringify(value), key, context)
}

export async function decryptJson<T>(payload: EncryptedPayload, key: CryptoKey, context: string): Promise<T> {
  return JSON.parse(await decryptText(payload, key, context)) as T
}
