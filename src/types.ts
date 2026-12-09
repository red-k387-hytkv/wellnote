export type View = 'all' | 'body' | 'meal' | 'exercise' | 'sleep'

export type BodyEntry = {
  id: string
  type: 'body'
  date: string
  weight: number
  bodyFat?: number
  waist?: number
}

export type MealEntry = {
  id: string
  type: 'meal'
  date: string
  name: string
  calories: number
  protein: number
  carbs: number
  fat: number
  estimated?: boolean
}

export type ExerciseEntry = {
  id: string
  type: 'exercise'
  date: string
  name: string
  minutes: number
  calories: number
  estimated?: boolean
}

export type SleepEntry = {
  id: string
  type: 'sleep'
  date: string
  minutes: number
  quality?: number
}

export type Entry = BodyEntry | MealEntry | ExerciseEntry | SleepEntry
export type DraftEntry =
  | Omit<BodyEntry, 'id'>
  | Omit<MealEntry, 'id'>
  | Omit<ExerciseEntry, 'id'>
  | Omit<SleepEntry, 'id'>

export type EncryptedPayload = {
  iv: string
  ciphertext: string
}

export type VaultRow = {
  user_id: string
  password_salt: string
  password_iv: string
  password_wrapped_key: string
  recovery_iv: string
  recovery_wrapped_key: string
  openai_key_iv: string | null
  openai_key_ciphertext: string | null
  updated_at: string
}

export type EncryptedEntryRow = {
  id: string
  user_id: string
  iv: string
  ciphertext: string
  updated_at: string
}

export type CachedState = {
  entries: Entry[]
  pendingUpserts: Entry[]
  pendingDeletes: string[]
  revision: number
  migrationReviewed: boolean
}
