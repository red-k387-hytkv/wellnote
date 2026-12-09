import type { EncryptedPayload } from './types'

const databaseName = 'wellnote-encrypted-cache-v1'
const keyStore = 'keys'
const stateStore = 'states'

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(keyStore)) database.createObjectStore(keyStore)
      if (!database.objectStoreNames.contains(stateStore)) database.createObjectStore(stateStore)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('端末内の暗号化ストレージを開けませんでした。'))
  })
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const database = await openDatabase()
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(storeName, mode)
    const request = action(transaction.objectStore(storeName))
    let result: T
    request.onsuccess = () => {
      result = request.result
    }
    request.onerror = () => {
      database.close()
      reject(request.error ?? new Error('端末内ストレージを読み書きできませんでした。'))
    }
    transaction.oncomplete = () => {
      database.close()
      resolve(result)
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('端末内ストレージの処理に失敗しました。'))
    }
  })
}

export function getCachedKey(userId: string) {
  return withStore<CryptoKey | undefined>(keyStore, 'readonly', (store) => store.get(userId))
}

export function setCachedKey(userId: string, key: CryptoKey) {
  return withStore<IDBValidKey>(keyStore, 'readwrite', (store) => store.put(key, userId))
}

export async function removeCachedKey(userId: string) {
  await withStore<undefined>(keyStore, 'readwrite', (store) => store.delete(userId))
}

export function getCachedState(userId: string) {
  return withStore<EncryptedPayload | undefined>(stateStore, 'readonly', (store) => store.get(userId))
}

export function setCachedState(userId: string, state: EncryptedPayload) {
  return withStore<IDBValidKey>(stateStore, 'readwrite', (store) => store.put(state, userId))
}

export async function removeCachedState(userId: string) {
  await withStore<undefined>(stateStore, 'readwrite', (store) => store.delete(userId))
}
