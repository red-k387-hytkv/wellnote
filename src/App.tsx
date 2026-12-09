import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { Activity, KeyRound, Leaf, LoaderCircle, LockKeyhole, Mail, ShieldCheck } from 'lucide-react'
import Dashboard from './Dashboard'
import {
  createKeyEnvelope,
  decryptJson,
  encryptJson,
  recoverAndResetPassword,
  unlockWithPassword,
} from './crypto'
import {
  createVault,
  fetchDecryptedEntries,
  getDecryptedApiKey,
  readVault,
  setEncryptedApiKey,
  updateVault,
  uploadPendingEntries,
} from './cloud-data'
import {
  getCachedKey,
  getCachedState,
  removeCachedKey,
  setCachedKey,
  setCachedState,
} from './local-cache'
import { isSupabaseConfigured, supabase } from './supabase'
import type { CachedState, Entry, VaultRow } from './types'
import './App.css'

type AuthMode = 'sign-in' | 'sign-up' | 'unlock' | 'recovery'

const emptyState = (): CachedState => ({
  entries: [],
  pendingUpserts: [],
  pendingDeletes: [],
  revision: 0,
  migrationReviewed: true,
})

function isEntry(value: unknown): value is Entry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Record<string, unknown>
  if (typeof entry.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(entry.id)) return false
  if (typeof entry.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return false
  const parsedDate = new Date(`${entry.date}T00:00:00`)
  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.getFullYear() !== Number(entry.date.slice(0, 4)) ||
    parsedDate.getMonth() + 1 !== Number(entry.date.slice(5, 7)) ||
    parsedDate.getDate() !== Number(entry.date.slice(8, 10))
  ) return false
  const inRange = (candidate: unknown, min: number, max: number) =>
    typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= min && candidate <= max

  if (entry.type === 'body') {
    return inRange(entry.weight, 20, 400) &&
      (entry.bodyFat === undefined || inRange(entry.bodyFat, 1, 75)) &&
      (entry.waist === undefined || inRange(entry.waist, 30, 250))
  }
  if (entry.type === 'meal') {
    return typeof entry.name === 'string' && entry.name.trim().length > 0 &&
      inRange(entry.calories, 0, 10000) &&
      inRange(entry.protein, 0, 1000) &&
      inRange(entry.carbs, 0, 1000) &&
      inRange(entry.fat, 0, 1000)
  }
  if (entry.type === 'exercise') {
    return typeof entry.name === 'string' && entry.name.trim().length > 0 &&
      inRange(entry.minutes, 1, 1440) && inRange(entry.calories, 0, 10000)
  }
  if (entry.type === 'sleep') {
    return inRange(entry.minutes, 15, 1440) &&
      (entry.quality === undefined || (inRange(entry.quality, 1, 5) && Number.isInteger(entry.quality)))
  }
  return false
}

function readLegacyEntries() {
  const raw = localStorage.getItem('wellnote.entries.v1')
  if (!raw) return []
  const value: unknown = JSON.parse(raw)
  if (!Array.isArray(value) || !value.every(isEntry)) {
    throw new Error('以前の端末記録を確認できません。ブラウザーの保存データを確認してください。')
  }
  return value
}

function AuthShell({
  user,
  mode,
  error,
  notice,
  loading,
  onModeChange,
  onSubmit,
  onForgotPassword,
  onSignOut,
}: {
  user: User | null
  mode: AuthMode
  error: string | null
  notice: string | null
  loading: boolean
  onModeChange: (mode: AuthMode) => void
  onSubmit: (email: string, password: string, recoveryKey: string) => Promise<void>
  onForgotPassword: (email: string) => Promise<void>
  onSignOut: () => void
}) {
  const [email, setEmail] = useState(user?.email ?? '')
  const [password, setPassword] = useState('')
  const [recoveryKey, setRecoveryKey] = useState('')
  const [forgotMessage, setForgotMessage] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await onSubmit(email.trim(), password, recoveryKey)
    setPassword('')
    setRecoveryKey('')
  }

  async function sendResetEmail() {
    setForgotMessage(null)
    try {
      await onForgotPassword(email.trim())
      setForgotMessage('パスワード再設定メールを送信しました。メール内のリンクを開き、復旧キーと新しいパスワードを入力してください。')
    } catch (caught) {
      setForgotMessage(caught instanceof Error ? caught.message : '再設定メールを送信できませんでした。')
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand"><span className="brand-mark"><Leaf size={19} /></span><strong>wellnote<span>.</span></strong></div>
        <div className="auth-heading">
          <div className="eyebrow"><LockKeyhole size={14} /> PRIVATE WELLNESS JOURNAL</div>
          <h1>{user ? (mode === 'recovery' ? '復旧キーで再設定' : '暗号化データを開く') : mode === 'sign-up' ? 'アカウントを作成' : 'ログイン'}</h1>
          <p>
            {user
              ? '記録はあなたのパスワードまたは復旧キーで暗号化されています。'
              : '端末をまたいで同期するため、メールアドレスでログインしてください。'}
          </p>
        </div>

        <div className="auth-security-note">
          <ShieldCheck size={18} />
          <span>記録とAPIキーは端末側で暗号化してから保存します。SupabaseのDBから平文は読み取れません。</span>
        </div>

        {notice && <div className="auth-notice" role="status">{notice}</div>}
        {forgotMessage && <div className="auth-notice" role="status">{forgotMessage}</div>}

        <form className="entry-form auth-form" onSubmit={(event) => void submit(event)}>
          {!user && (
            <label className="field">
              <span><Mail size={13} />メールアドレス</span>
              <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </label>
          )}
          {mode === 'recovery' ? (
            <>
              <label className="field">
                <span><KeyRound size={13} />復旧キー</span>
                <input type="password" autoComplete="off" value={recoveryKey} onChange={(event) => setRecoveryKey(event.target.value)} required />
              </label>
              <label className="field">
                <span>新しいパスワード <small>12文字以上</small></span>
                <input type="password" autoComplete="new-password" minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} required />
              </label>
            </>
          ) : (
            <label className="field">
              <span>パスワード <small>{mode === 'sign-up' ? '12文字以上' : ''}</small></span>
              <input
                type="password"
                autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
                minLength={mode === 'sign-up' ? 12 : undefined}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
          )}

          {error && <div className="ai-error" role="alert">{error}</div>}
          <button className="button button-primary auth-submit" type="submit" disabled={loading}>
            {loading ? <LoaderCircle className="spin-icon" size={17} /> : <Activity size={17} />}
            {loading ? '処理中…' : mode === 'sign-up' ? 'アカウントを作成' : mode === 'recovery' ? '復旧してパスワードを更新' : user ? 'データを開く' : 'ログイン'}
          </button>
        </form>

        <div className="auth-links">
          {user ? (
            <>
              {mode !== 'recovery' && <button type="button" onClick={() => onModeChange('recovery')}>復旧キーを使う</button>}
              {mode === 'recovery' && <button type="button" onClick={() => onModeChange('unlock')}>パスワードで開く</button>}
              <button type="button" onClick={onSignOut}>別のアカウントでログイン</button>
            </>
          ) : (
            <>
              {mode === 'sign-in' && (
                <>
                  <button type="button" onClick={() => void sendResetEmail()}>パスワードを忘れた場合</button>
                  <button type="button" onClick={() => onModeChange('sign-up')}>アカウントを作成</button>
                </>
              )}
              {mode === 'sign-up' && <button type="button" onClick={() => onModeChange('sign-in')}>ログインに戻る</button>}
            </>
          )}
        </div>
        <p className="auth-footnote">パスワードと復旧キーの両方を失うと、暗号化した記録を復元できません。</p>
      </section>
    </main>
  )
}

function RecoveryKeyNotice({ recoveryKey, onContinue }: { recoveryKey: string; onContinue: () => void }) {
  const [copyMessage, setCopyMessage] = useState('')
  const [confirmed, setConfirmed] = useState(false)

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(recoveryKey)
      setCopyMessage('復旧キーをコピーしました。安全な場所に保存してください。')
    } catch {
      setCopyMessage('コピーできませんでした。復旧キーを選択して手動で保存してください。')
    }
  }

  function downloadKey() {
    const blob = new Blob([`wellnote 復旧キー\n${recoveryKey}\n`], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'wellnote-recovery-key.txt'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <main className="auth-page">
      <section className="auth-card recovery-card">
        <div className="auth-brand"><span className="brand-mark"><KeyRound size={18} /></span><strong>復旧キーを保管</strong></div>
        <h1>このキーは一度だけ表示されます</h1>
        <p>新しい端末で開くときや、パスワードを忘れたときに必要です。パスワードとは別の安全な場所に保管してください。</p>
        <code className="recovery-key">{recoveryKey}</code>
        {copyMessage && <div className="auth-notice" role="status">{copyMessage}</div>}
        <label className="recovery-confirm">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
          <span>復旧キーを安全な場所に保存しました</span>
        </label>
        <div className="modal-actions recovery-actions">
          <button className="button button-quiet" type="button" onClick={() => void copyKey()}>コピー</button>
          <button className="button button-quiet" type="button" onClick={downloadKey}>キーをダウンロード</button>
          <button className="button button-primary" type="button" onClick={onContinue} disabled={!confirmed}>続ける</button>
        </div>
      </section>
    </main>
  )
}

function MigrationNotice({
  count,
  onImport,
  onSkip,
}: {
  count: number
  onImport: () => void
  onSkip: () => void
}) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand"><span className="brand-mark"><Leaf size={19} /></span><strong>以前の記録</strong></div>
        <h1>端末に保存された記録があります</h1>
        <p>{count}件の以前の記録がこのブラウザーにあります。移行すると暗号化して保存し、古い平文データを端末から削除します。移行しない場合は旧データがブラウザー内に残ります。</p>
        <div className="modal-actions">
          <button className="button button-quiet" type="button" onClick={onSkip}>今回は移行しない</button>
          <button className="button button-primary" type="button" onClick={onImport}>暗号化して移行</button>
        </div>
      </section>
    </main>
  )
}

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [dataKey, setDataKey] = useState<CryptoKey | null>(null)
  const [sessionChecked, setSessionChecked] = useState(false)
  const [loadedDataUserId, setLoadedDataUserId] = useState<string | null>(null)
  const [loadRetry, setLoadRetry] = useState(0)
  const [authMode, setAuthMode] = useState<AuthMode>('sign-in')
  const [authError, setAuthError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [authLoading, setAuthLoading] = useState(false)
  const [syncMessage, setSyncMessage] = useState('')
  const [entries, setEntries] = useState<Entry[]>([])
  const [vault, setVault] = useState<VaultRow | null>(null)
  const [recoveryKeyToShow, setRecoveryKeyToShow] = useState<string | null>(null)
  const [legacyEntries, setLegacyEntries] = useState<Entry[] | null>(null)
  const cacheRef = useRef<CachedState | null>(null)
  const activeUserIdRef = useRef<string | null>(null)
  const syncingRef = useRef(false)
  const syncAgainRef = useRef(false)
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve())
  const syncEntriesRef = useRef<() => Promise<void>>(async () => undefined)
  const recoveryInProgressRef = useRef(false)
  const authReady = !isSupabaseConfigured || sessionChecked
  const dataReady = Boolean(user && dataKey && loadedDataUserId === user.id)

  useEffect(() => {
    if (!supabase) return
    let active = true
    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return
      const currentUser = session?.user ?? null
      const previousUserId = activeUserIdRef.current
      activeUserIdRef.current = currentUser?.id ?? null
      if (currentUser && previousUserId && previousUserId !== currentUser.id) {
        setDataKey(null)
        setLoadedDataUserId(null)
        setEntries([])
        setVault(null)
        setLegacyEntries(null)
        cacheRef.current = null
      }
      setUser(currentUser)
      if (!currentUser) {
        recoveryInProgressRef.current = false
        setDataKey(null)
        setLoadedDataUserId(null)
        setEntries([])
        setVault(null)
        cacheRef.current = null
        if (event === 'SIGNED_OUT') setAuthMode('sign-in')
        return
      }
      if (event === 'PASSWORD_RECOVERY') {
        recoveryInProgressRef.current = true
        setAuthMode('recovery')
        setDataKey(null)
      } else if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
        setAuthMode('unlock')
      }
      const recoveryLink =
        new URLSearchParams(window.location.hash.slice(1)).get('type') === 'recovery' ||
        new URLSearchParams(window.location.search).has('code')
      if (
        (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') &&
        !recoveryLink &&
        !recoveryInProgressRef.current
      ) {
        void getCachedKey(currentUser.id).then((key) => {
          if (active && key) setDataKey(key)
        }).catch((caught: unknown) => {
          if (active) setAuthError(caught instanceof Error ? caught.message : '端末の暗号化キーを読み込めませんでした。')
        })
      }
    })

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) setAuthError(`ログイン状態を確認できませんでした: ${error.message}`)
      const currentUser = data.session?.user ?? null
      activeUserIdRef.current = currentUser?.id ?? null
      setUser(currentUser)
      if (currentUser) {
        const recoveryLink =
          new URLSearchParams(window.location.hash.slice(1)).get('type') === 'recovery' ||
          new URLSearchParams(window.location.search).has('code')
        if (!recoveryLink && !recoveryInProgressRef.current) {
          void getCachedKey(currentUser.id).then((key) => {
            if (active && key) setDataKey(key)
          }).catch((caught: unknown) => {
            if (active) setAuthError(caught instanceof Error ? caught.message : '端末の暗号化キーを読み込めませんでした。')
          })
        }
      }
      setSessionChecked(true)
    }).catch((caught: unknown) => {
      if (!active) return
      setAuthError(caught instanceof Error ? caught.message : 'ログイン状態を確認できませんでした。')
      setSessionChecked(true)
    })

    return () => {
      active = false
      authListener.subscription.unsubscribe()
    }
  }, [])

  const persistState = useCallback((userId: string, key: CryptoKey, state: CachedState) => {
    const pending = persistQueueRef.current.catch(() => undefined).then(async () => {
      const encrypted = await encryptJson(state, key, `${userId}:local-cache`)
      await setCachedState(userId, encrypted)
    })
    persistQueueRef.current = pending
    return pending
  }, [])

  const syncEntries = useCallback(async () => {
    if (!user || !dataKey) return
    if (activeUserIdRef.current !== user.id) return
    if (!navigator.onLine) {
      setSyncMessage('オフラインです。記録は端末に暗号化して保存し、接続時に同期します。')
      return
    }
    if (syncingRef.current) {
      syncAgainRef.current = true
      return
    }

    syncingRef.current = true
    setSyncMessage('')
    try {
      do {
        syncAgainRef.current = false
        await persistQueueRef.current
        const startingState = cacheRef.current
        if (!startingState) break
        await uploadPendingEntries(
          user.id,
          dataKey,
          startingState.pendingUpserts,
          startingState.pendingDeletes,
        )
        const remoteEntries = await fetchDecryptedEntries(user.id, dataKey)
        if (activeUserIdRef.current !== user.id) return
        const latestState = cacheRef.current ?? startingState
        const changedDuringSync = latestState.revision !== startingState.revision
        let nextState: CachedState
        if (changedDuringSync) {
          const merged = new Map(remoteEntries.map((entry) => [entry.id, entry]))
          for (const id of latestState.pendingDeletes) merged.delete(id)
          for (const entry of latestState.pendingUpserts) merged.set(entry.id, entry)
          nextState = {
            ...latestState,
            entries: [...merged.values()],
            revision: latestState.revision + 1,
          }
          syncAgainRef.current = true
        } else {
          nextState = {
            ...latestState,
            entries: remoteEntries,
            pendingUpserts: [],
            pendingDeletes: [],
            revision: latestState.revision + 1,
          }
        }
        cacheRef.current = nextState
        setEntries(nextState.entries)
        await persistState(user.id, dataKey, nextState)
      } while (syncAgainRef.current && navigator.onLine)
      if (!navigator.onLine) {
        setSyncMessage('オフラインです。変更は暗号化して端末に保存しています。')
      } else {
        setSyncMessage('')
      }
    } catch (caught) {
      if (activeUserIdRef.current === user.id) {
        setSyncMessage(caught instanceof Error ? caught.message : '同期に失敗しました。接続を確認して再試行してください。')
      }
    } finally {
      syncingRef.current = false
      if (syncAgainRef.current && navigator.onLine) void syncEntriesRef.current()
    }
  }, [dataKey, persistState, user])

  useEffect(() => {
    syncEntriesRef.current = syncEntries
  }, [syncEntries])

  useEffect(() => {
    if (!user || !dataKey) return
    let active = true
    void (async () => {
      try {
        const cached = await getCachedState(user.id)
        let state: CachedState
        if (cached) {
          state = await decryptJson<CachedState>(cached, dataKey, `${user.id}:local-cache`)
          if (!state.migrationReviewed) setLegacyEntries(readLegacyEntries())
        } else {
          const legacy = readLegacyEntries()
          state = { ...emptyState(), migrationReviewed: legacy.length === 0 }
          if (legacy.length > 0) setLegacyEntries(legacy)
        }
        if (!active) return
        cacheRef.current = state
        setEntries(state.entries)
        setLoadedDataUserId(user.id)
        if (!cached) await persistState(user.id, dataKey, state)
        if (navigator.onLine) {
          void readVault(user.id).then((currentVault) => {
            if (active) setVault(currentVault)
          }).catch((caught: unknown) => {
            if (active) setSyncMessage(caught instanceof Error ? caught.message : '暗号化設定を読み込めませんでした。')
          })
        }
        if (navigator.onLine) await syncEntries()
        else setSyncMessage('オフラインです。保存済みの記録を表示しています。')
      } catch (caught) {
        if (!active) return
        setSyncMessage(caught instanceof Error ? caught.message : '暗号化データを読み込めませんでした。')
        setLoadedDataUserId(null)
      }
    })()
    const onOnline = () => void syncEntries()
    const onFocus = () => void syncEntries()
    const onOffline = () => setSyncMessage('オフラインです。記録は端末に暗号化して保存し、接続時に同期します。')
    const refreshInterval = window.setInterval(() => void syncEntries(), 30_000)
    window.addEventListener('online', onOnline)
    window.addEventListener('focus', onFocus)
    window.addEventListener('offline', onOffline)
    return () => {
      active = false
      window.clearInterval(refreshInterval)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('offline', onOffline)
    }
  }, [dataKey, loadRetry, persistState, syncEntries, user])

  async function unlockAccount(currentUser: User, password: string) {
    const cachedKey = await getCachedKey(currentUser.id)
    const currentVault = await readVault(currentUser.id)
    setVault(currentVault)
    if (cachedKey) {
      setDataKey(cachedKey)
      return
    }
    if (!currentVault) {
      const result = await createKeyEnvelope(currentUser.id, password)
      const newVault: VaultRow = {
        user_id: currentUser.id,
        ...result.envelope,
        openai_key_iv: null,
        openai_key_ciphertext: null,
        updated_at: new Date().toISOString(),
      }
      try {
        await createVault(newVault)
      } catch (error) {
        const existingVault = await readVault(currentUser.id)
        if (!existingVault) throw error
        setVault(existingVault)
        const key = await unlockWithPassword(existingVault, password)
        await setCachedKey(currentUser.id, key)
        setDataKey(key)
        return
      }
      setRecoveryKeyToShow(result.recoveryKey)
      await setCachedKey(currentUser.id, result.dataKey)
      setVault(newVault)
      setDataKey(result.dataKey)
      return
    }
    const key = await unlockWithPassword(currentVault, password)
    await setCachedKey(currentUser.id, key)
    setDataKey(key)
  }

  async function handleAuthSubmit(email: string, password: string, recoveryKey: string) {
    setAuthError(null)
    setNotice(null)
    setAuthLoading(true)
    try {
      if (!supabase) throw new Error('Supabaseの設定がありません。READMEの公開設定を確認してください。')
      if (authMode === 'sign-up') {
        if (password.length < 12) throw new Error('パスワードは12文字以上にしてください。')
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.href },
        })
        if (error) throw new Error(`アカウントを作成できませんでした: ${error.message}`)
        if (data.user && data.session) {
          setUser(data.user)
          await unlockAccount(data.user, password)
        } else {
          setNotice('確認メールを送信しました。メール内のリンクから登録を完了してください。')
          setAuthMode('sign-in')
        }
        return
      }

      if (authMode === 'recovery' && user) {
        if (password.length < 12) throw new Error('新しいパスワードは12文字以上にしてください。')
        const currentVault = vault ?? await readVault(user.id)
        if (!currentVault) throw new Error('暗号化設定が見つかりません。')
        const recovered = await recoverAndResetPassword(currentVault, recoveryKey, password)
        const { error: authUpdateError } = await supabase.auth.updateUser({ password })
        if (authUpdateError) throw new Error(`ログインパスワードを更新できませんでした: ${authUpdateError.message}`)
        await updateVault(user.id, {
          password_salt: recovered.password_salt,
          password_iv: recovered.password_iv,
          password_wrapped_key: recovered.password_wrapped_key,
        })
        await setCachedKey(user.id, recovered.dataKey)
        setVault({ ...currentVault, password_salt: recovered.password_salt, password_iv: recovered.password_iv, password_wrapped_key: recovered.password_wrapped_key })
        recoveryInProgressRef.current = false
        setDataKey(recovered.dataKey)
        setAuthMode('unlock')
        return
      }

      if (user) {
        await unlockAccount(user, password)
        recoveryInProgressRef.current = false
        return
      }

      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) throw new Error(`ログインできませんでした: ${error.message}`)
      if (!data.user) throw new Error('アカウント情報を取得できませんでした。')
      setUser(data.user)
      await unlockAccount(data.user, password)
    } catch (caught) {
      setAuthError(caught instanceof Error ? caught.message : '処理に失敗しました。入力内容を確認してください。')
    } finally {
      setAuthLoading(false)
    }
  }

  async function handleForgotPassword(email: string) {
    setAuthError(null)
    if (!supabase) throw new Error('Supabaseの設定がありません。')
    if (!email) throw new Error('先にメールアドレスを入力してください。')
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.href })
    if (error) throw new Error(`再設定メールを送信できませんでした: ${error.message}`)
  }

  async function handleSignOut() {
    if (!supabase || !user) return
    setAuthError(null)
    try {
      if (navigator.onLine) await syncEntries()
      await supabase.auth.signOut()
      await removeCachedKey(user.id)
    } catch (caught) {
      setAuthError(caught instanceof Error ? caught.message : 'ログアウトできませんでした。')
    }
  }

  async function persistEntries(nextEntries: Entry[]) {
    if (!user || !dataKey || !cacheRef.current) return
    if (activeUserIdRef.current !== user.id) return
    const previous = cacheRef.current
    const previousById = new Map(previous.entries.map((entry) => [entry.id, entry]))
    const nextById = new Map(nextEntries.map((entry) => [entry.id, entry]))
    const changedEntries = nextEntries.filter((entry) => JSON.stringify(previousById.get(entry.id)) !== JSON.stringify(entry))
    const removedIds = previous.entries.filter((entry) => !nextById.has(entry.id)).map((entry) => entry.id)
    const pendingUpserts = new Map(previous.pendingUpserts.map((entry) => [entry.id, entry]))
    for (const entry of changedEntries) pendingUpserts.set(entry.id, entry)
    const pendingDeletes = new Set(previous.pendingDeletes)
    for (const id of removedIds) {
      pendingUpserts.delete(id)
      pendingDeletes.add(id)
    }
    for (const entry of changedEntries) pendingDeletes.delete(entry.id)
    const nextState: CachedState = {
      ...previous,
      entries: nextEntries,
      pendingUpserts: [...pendingUpserts.values()],
      pendingDeletes: [...pendingDeletes],
      revision: previous.revision + 1,
      migrationReviewed: true,
    }
    cacheRef.current = nextState
    setEntries(nextEntries)
    try {
      await persistState(user.id, dataKey, nextState)
      if (navigator.onLine) void syncEntries()
      else setSyncMessage('オフラインです。変更は端末に暗号化して保存し、接続時に同期します。')
    } catch (caught) {
      setSyncMessage(caught instanceof Error ? caught.message : '変更を端末に保存できませんでした。')
      throw caught
    }
  }

  async function markLegacyMigrationReviewed() {
    if (!user || !dataKey || !cacheRef.current) return
    const nextState = { ...cacheRef.current, migrationReviewed: true, revision: cacheRef.current.revision + 1 }
    cacheRef.current = nextState
    try {
      await persistState(user.id, dataKey, nextState)
      setLegacyEntries(null)
    } catch (caught) {
      setSyncMessage(caught instanceof Error ? caught.message : '移行設定を端末に保存できませんでした。')
    }
  }

  async function loadApiKey() {
    if (!user || !dataKey) throw new Error('暗号化データを開いてから利用してください。')
    const currentVault = await readVault(user.id)
    if (!currentVault) throw new Error('暗号化設定が見つかりません。')
    setVault(currentVault)
    return getDecryptedApiKey(user.id, dataKey, currentVault)
  }

  async function saveApiKey(apiKey: string) {
    if (!user || !dataKey) throw new Error('ログイン状態を確認してください。')
    const currentVault = vault ?? await readVault(user.id)
    if (!currentVault) throw new Error('暗号化設定が見つかりません。')
    const encrypted = await setEncryptedApiKey(user.id, dataKey, apiKey)
    setVault({
      ...currentVault,
      openai_key_iv: encrypted.iv,
      openai_key_ciphertext: encrypted.ciphertext,
    })
  }

  async function removeApiKey() {
    if (!user) throw new Error('ログイン状態を確認してください。')
    await updateVault(user.id, { openai_key_iv: null, openai_key_ciphertext: null })
    if (vault) setVault({ ...vault, openai_key_iv: null, openai_key_ciphertext: null })
  }

  async function importLegacyEntries() {
    if (!legacyEntries) return
    try {
      await persistEntries(legacyEntries)
      localStorage.removeItem('wellnote.entries.v1')
      setLegacyEntries(null)
    } catch {
      setSyncMessage('暗号化した移行データを端末に保存できませんでした。元の記録は削除していません。')
    }
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <div className="auth-brand"><span className="brand-mark"><Leaf size={19} /></span><strong>wellnote<span>.</span></strong></div>
          <h1>クラウド設定が必要です</h1>
          <p>SupabaseのURLと公開キーがまだ設定されていません。プロジェクトを用意し、READMEの手順でGitHub Actionsの変数を設定してください。</p>
          <div className="auth-security-note"><ShieldCheck size={18} /><span>記録内容やOpenAI APIキーは暗号化して保存します。公開用キー以外の秘密鍵をアプリへ設定しないでください。</span></div>
        </section>
      </main>
    )
  }

  if (!authReady) {
    return <main className="auth-page"><div className="auth-loading"><LoaderCircle className="spin-icon" size={22} />ログイン状態を確認しています…</div></main>
  }

  if (recoveryKeyToShow) {
    return <RecoveryKeyNotice recoveryKey={recoveryKeyToShow} onContinue={() => setRecoveryKeyToShow(null)} />
  }

  if (user && dataKey && dataReady && legacyEntries?.length) {
    return (
      <MigrationNotice
        count={legacyEntries.length}
        onImport={importLegacyEntries}
        onSkip={() => void markLegacyMigrationReviewed()}
      />
    )
  }

  if (user && dataKey && dataReady) {
    return (
      <Dashboard
        entries={entries}
        syncMessage={syncMessage}
        apiKeyConfigured={Boolean(vault?.openai_key_iv && vault.openai_key_ciphertext)}
        onEntriesChange={(next) => void persistEntries(next)}
        loadApiKey={loadApiKey}
        saveApiKey={saveApiKey}
        removeApiKey={removeApiKey}
        onSignOut={() => void handleSignOut()}
      />
    )
  }

  if (user && dataKey && !dataReady) {
    return (
      <main className="auth-page">
        <div className="auth-loading">
          {syncMessage
            ? <><span role="alert">{syncMessage}</span><button className="button button-primary" type="button" onClick={() => setLoadRetry((value) => value + 1)}>再試行</button></>
            : <><LoaderCircle className="spin-icon" size={22} />暗号化データを読み込んでいます…</>}
        </div>
      </main>
    )
  }

  return (
    <AuthShell
      user={user}
      mode={user ? authMode : authMode === 'unlock' || authMode === 'recovery' ? 'sign-in' : authMode}
      error={authError}
      notice={notice}
      loading={authLoading}
      onModeChange={(mode) => {
        setAuthError(null)
        setAuthMode(mode)
      }}
      onSubmit={handleAuthSubmit}
      onForgotPassword={handleForgotPassword}
      onSignOut={() => void handleSignOut()}
    />
  )
}

export default App
