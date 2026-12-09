import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bot,
  CalendarDays,
  Check,
  ChevronDown,
  CircleHelp,
  Dumbbell,
  Flame,
  Footprints,
  Heart,
  KeyRound,
  LoaderCircle,
  Leaf,
  LogOut,
  Moon,
  Plus,
  Send,
  Salad,
  Scale,
  Settings2,
  Sparkles,
  Trash2,
  Utensils,
  Weight,
  X,
} from 'lucide-react'
import type { BodyEntry, DraftEntry, Entry, ExerciseEntry, MealEntry, SleepEntry, View } from './types'
import './App.css'

type DashboardProps = {
  entries: Entry[]
  syncMessage: string
  apiKeyConfigured: boolean
  onEntriesChange: (entries: Entry[]) => void
  loadApiKey: () => Promise<string | null>
  saveApiKey: (apiKey: string) => Promise<void>
  removeApiKey: () => Promise<void>
  onSignOut: () => void
}

const viewLabels: Record<View, string> = {
  all: 'ホーム',
  body: '体形記録',
  meal: '食事記録',
  exercise: '運動記録',
  sleep: '睡眠記録',
}

function localDate(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDate(value: string) {
  const [, month, day] = value.split('-')
  return `${Number(month)}月${Number(day)}日`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isNumberBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function parseAiEntries(value: unknown, today: string): DraftEntry[] {
  if (!isRecord(value) || !Array.isArray(value.entries)) {
    throw new Error('ChatGPTから読み取った結果の形式が正しくありません。')
  }
  if (value.entries.length === 0) {
    throw new Error('記録として読み取れる内容がありませんでした。入力を変えてもう一度お試しください。')
  }

  return value.entries.map((entry): DraftEntry => {
    if (!isRecord(entry) || typeof entry.date !== 'string' || entry.date > today) {
      throw new Error('記録の日付を確認してください。未来の日付は保存できません。')
    }

    const date = entry.date
    const month = Number(date.slice(5, 7))
    const day = Number(date.slice(8, 10))
    const parsedDate = new Date(`${date}T00:00:00`)
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      parsedDate.getFullYear() !== Number(date.slice(0, 4)) ||
      parsedDate.getMonth() + 1 !== month ||
      parsedDate.getDate() !== day
    ) {
      throw new Error('記録の日付を確認してください。')
    }

    if (entry.type === 'body') {
      if (
        !isNumberBetween(entry.weight, 20, 400) ||
        (entry.bodyFat !== null && entry.bodyFat !== undefined && !isNumberBetween(entry.bodyFat, 1, 75)) ||
        (entry.waist !== null && entry.waist !== undefined && !isNumberBetween(entry.waist, 30, 250))
      ) {
        throw new Error('体形の数値を確認してください。')
      }
      return {
        type: 'body',
        date,
        weight: entry.weight,
        ...(entry.bodyFat !== null ? { bodyFat: entry.bodyFat } : {}),
        ...(entry.waist !== null ? { waist: entry.waist } : {}),
      }
    }

    if (entry.type === 'meal') {
      if (
        typeof entry.name !== 'string' ||
        !entry.name.trim() ||
        !isNumberBetween(entry.calories, 0, 10000) ||
        !isNumberBetween(entry.protein, 0, 1000) ||
        !isNumberBetween(entry.carbs, 0, 1000) ||
        !isNumberBetween(entry.fat, 0, 1000) ||
        typeof entry.estimated !== 'boolean'
      ) {
        throw new Error('食事の内容や栄養値を確認してください。')
      }
      return {
        type: 'meal',
        date,
        name: entry.name.trim(),
        calories: entry.calories,
        protein: entry.protein,
        carbs: entry.carbs,
        fat: entry.fat,
        estimated: entry.estimated,
      }
    }

    if (entry.type === 'exercise') {
      if (
        typeof entry.name !== 'string' ||
        !entry.name.trim() ||
        !isNumberBetween(entry.minutes, 1, 1440) ||
        !isNumberBetween(entry.calories, 0, 10000) ||
        typeof entry.estimated !== 'boolean'
      ) {
        throw new Error('運動の内容や時間を確認してください。')
      }
      return {
        type: 'exercise',
        date,
        name: entry.name.trim(),
        minutes: entry.minutes,
        calories: entry.calories,
        estimated: entry.estimated,
      }
    }

    if (entry.type === 'sleep') {
      if (
        !isNumberBetween(entry.minutes, 15, 1440) ||
        (entry.quality !== null && entry.quality !== undefined &&
          (!isNumberBetween(entry.quality, 1, 5) || !Number.isInteger(entry.quality)))
      ) {
        throw new Error('睡眠時間や睡眠の質を確認してください。')
      }
      return {
        type: 'sleep',
        date,
        minutes: entry.minutes,
        ...(entry.quality != null ? { quality: entry.quality } : {}),
      }
    }

    throw new Error('対応していない記録が含まれています。')
  })
}

function AiEntryModal({
  today,
  apiKey,
  onClose,
  onSave,
}: {
  today: string
  apiKey: string
  onClose: () => void
  onSave: (entries: DraftEntry[]) => void
}) {
  const [message, setMessage] = useState('')
  const [preview, setPreview] = useState<DraftEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoading(true)
    setError(null)
    setPreview(null)

    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: 'wellness_records',
              strict: true,
              schema: {
                type: 'object',
                additionalProperties: false,
                required: ['entries'],
                properties: {
                  entries: {
                    type: 'array',
                    items: {
                      type: 'object',
                      additionalProperties: false,
                      required: ['type', 'date', 'weight', 'bodyFat', 'waist', 'name', 'calories', 'protein', 'carbs', 'fat', 'estimated', 'minutes', 'quality'],
                      properties: {
                        type: { type: 'string', enum: ['body', 'meal', 'exercise', 'sleep'] },
                        date: { type: 'string', description: 'YYYY-MM-DD' },
                        weight: { type: ['number', 'null'] },
                        bodyFat: { type: ['number', 'null'] },
                        waist: { type: ['number', 'null'] },
                        name: { type: ['string', 'null'] },
                        calories: { type: ['number', 'null'] },
                        protein: { type: ['number', 'null'] },
                        carbs: { type: ['number', 'null'] },
                        fat: { type: ['number', 'null'] },
                        estimated: { type: 'boolean' },
                        minutes: { type: ['number', 'null'] },
                        quality: { type: ['number', 'null'] },
                      },
                    },
                  },
                },
              },
            },
          },
          messages: [
            {
              role: 'system',
              content: `ユーザーの文章から、体形・食事・運動・睡眠の記録だけを抽出してJSON化してください。今日の日付は${today}です。明示された過去の日付はその日付を使い、日付指定がなければ今日にしてください。体重、体脂肪率、ウエスト、運動時間、睡眠時間、睡眠の質は文章にない数値を推測せず、該当しない項目はnullにしてください。睡眠時間は分、睡眠の質は1～5の整数で出力してください。食事と運動のカロリー・食事の栄養素が記載されていない場合のみ、一般的な量に基づく目安を推定してください。推定値が一つでもある食事・運動はestimatedをtrueにしてください。数値が不明な運動消費カロリーは0にしてください。文章にない記録を作らないでください。`,
            },
            { role: 'user', content: message.trim() },
          ],
        }),
      })

      const payload: unknown = await response.json()
      if (!response.ok) {
        const apiError = isRecord(payload) && isRecord(payload.error) ? payload.error.message : null
        throw new Error(
          typeof apiError === 'string'
            ? `OpenAI APIエラー (${response.status}): ${apiError}`
            : `OpenAI APIエラー (${response.status})。APIキーや利用設定をご確認ください。`,
        )
      }

      const content = isRecord(payload) &&
        Array.isArray(payload.choices) &&
        isRecord(payload.choices[0]) &&
        isRecord(payload.choices[0].message)
        ? payload.choices[0].message.content
        : null
      if (typeof content !== 'string') {
        throw new Error('ChatGPTから記録データを受け取れませんでした。入力を変えてもう一度お試しください。')
      }
      setPreview(parseAiEntries(JSON.parse(content), today))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '記録を読み取れませんでした。時間をおいて再度お試しください。')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !loading) onClose()
    }}>
      <section className="entry-modal ai-modal" role="dialog" aria-modal="true" aria-labelledby="ai-modal-title">
        <div className="modal-heading">
          <div>
            <span className="eyebrow"><Bot size={14} /> CHATGPT INPUT</span>
            <h2 id="ai-modal-title">話すように記録を入力</h2>
          </div>
          <button className="icon-button" type="button" aria-label="閉じる" onClick={onClose} disabled={loading}>
            <X size={20} />
          </button>
        </div>

        <div className="ai-privacy-note">
          <CircleHelp size={16} />
          <span>入力した文章とAPIキーはOpenAIに送信されます。記録は確認後に暗号化して同期されます。</span>
        </div>

        <form className="entry-form ai-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>今日の記録を自然な文章で</span>
            <textarea
              rows={4}
              maxLength={2000}
              placeholder="例：朝ごはんはトーストとゆで卵。昼に30分歩いた。体重は58.2kg。"
              value={message}
              onChange={(event) => {
                setMessage(event.target.value)
                setPreview(null)
                setError(null)
              }}
              required
            />
          </label>
          {error && <div className="ai-error" role="alert">{error}</div>}

          {preview && (
            <div className="ai-preview" aria-live="polite">
              <strong>読み取った記録（{preview.length}件）</strong>
              <span className="ai-preview-note">内容を確認してから暗号化して保存します。栄養・消費カロリーの推定値は目安です。</span>
              {preview.map((entry, index) => (
                <div className="ai-preview-row" key={`${entry.type}-${index}`}>
                  <span>{entry.type === 'body' ? '体形' : entry.type === 'meal' ? '食事' : entry.type === 'exercise' ? '運動' : '睡眠'}</span>
                  <strong>
                    {entry.type === 'body'
                      ? `${entry.weight} kg${entry.bodyFat != null ? ` · 体脂肪 ${entry.bodyFat}%` : ''}`
                      : entry.type === 'meal'
                        ? `${entry.name} · ${entry.calories} kcal${entry.estimated ? '（目安）' : ''}`
                        : entry.type === 'exercise'
                          ? `${entry.name} · ${entry.minutes} 分${entry.calories > 0 ? ` · ${entry.calories} kcal${entry.estimated ? '（目安）' : ''}` : ''}`
                          : `${Math.floor(entry.minutes / 60)}時間${entry.minutes % 60 ? ` ${entry.minutes % 60}分` : ''}${entry.quality ? ` · 質 ${entry.quality}/5` : ''}`}
                  </strong>
                  <small>{formatDate(entry.date)}</small>
                </div>
              ))}
            </div>
          )}

          <div className="modal-actions">
            <button className="button button-quiet" type="button" onClick={onClose} disabled={loading}>キャンセル</button>
            {preview ? (
              <button className="button button-primary" type="button" onClick={() => onSave(preview)}>
                <Check size={17} />この内容を保存
              </button>
            ) : (
              <button className="button button-primary" type="submit" disabled={loading}>
                {loading ? <LoaderCircle className="spin-icon" size={16} /> : <Send size={16} />}
                {loading ? '読み取り中…' : 'ChatGPTで読み取る'}
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  )
}

function AiKeyModal({
  onClose,
  onSave,
  onRemove,
  hasSavedKey,
}: {
  onClose: () => void
  onSave: (apiKey: string) => Promise<void>
  onRemove: () => Promise<void>
  hasSavedKey: boolean
}) {
  const [apiKey, setApiKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoading(true)
    setError(null)
    try {
      await onSave(apiKey.trim())
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'APIキーを保存できませんでした。')
    } finally {
      setLoading(false)
    }
  }

  async function handleRemove() {
    setLoading(true)
    setError(null)
    try {
      await onRemove()
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'APIキーを削除できませんでした。')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !loading) onClose()
    }}>
      <section className="entry-modal" role="dialog" aria-modal="true" aria-labelledby="key-modal-title">
        <div className="modal-heading">
          <div>
            <span className="eyebrow"><KeyRound size={14} /> OPENAI API KEY</span>
            <h2 id="key-modal-title">ChatGPT入力の設定</h2>
          </div>
          <button className="icon-button" type="button" aria-label="閉じる" onClick={onClose} disabled={loading}>
            <X size={20} />
          </button>
        </div>
        <div className="ai-privacy-note">
          <CircleHelp size={16} />
          <span>APIキーはこの端末で暗号化してから保存します。SupabaseのDBから平文は読み取れません。OpenAIに送信するときだけ復号されます。</span>
        </div>
        <form className="entry-form" onSubmit={handleSave}>
          <label className="field">
            <span>OpenAI APIキー</span>
            <input
              type="password"
              autoComplete="new-password"
              placeholder="sk-..."
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              required
            />
          </label>
          {error && <div className="ai-error" role="alert">{error}</div>}
          <div className="modal-actions">
            {hasSavedKey && (
              <button className="button button-quiet" type="button" onClick={() => void handleRemove()} disabled={loading}>
                保存済みキーを削除
              </button>
            )}
            <button className="button button-quiet" type="button" onClick={onClose} disabled={loading}>キャンセル</button>
            <button className="button button-primary" type="submit" disabled={loading}>
              {loading ? <LoaderCircle className="spin-icon" size={16} /> : <Check size={16} />}
              保存
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

function EntryModal({
  entry,
  initialType,
  onClose,
  onSave,
}: {
  entry: Entry | null
  initialType: View
  onClose: () => void
  onSave: (value: Entry) => void
}) {
  const [type, setType] = useState<Entry['type']>(
    entry?.type ?? (initialType === 'all' ? 'body' : initialType),
  )
  const [date, setDate] = useState(entry?.date ?? localDate())
  const [name, setName] = useState(
    entry?.type === 'meal' || entry?.type === 'exercise' ? entry.name : '',
  )
  const [weight, setWeight] = useState(entry?.type === 'body' ? String(entry.weight) : '')
  const [bodyFat, setBodyFat] = useState(
    entry?.type === 'body' && entry.bodyFat != null ? String(entry.bodyFat) : '',
  )
  const [waist, setWaist] = useState(
    entry?.type === 'body' && entry.waist != null ? String(entry.waist) : '',
  )
  const [calories, setCalories] = useState(
    entry?.type === 'meal' || entry?.type === 'exercise' ? String(entry.calories) : '',
  )
  const [protein, setProtein] = useState(entry?.type === 'meal' ? String(entry.protein) : '')
  const [carbs, setCarbs] = useState(entry?.type === 'meal' ? String(entry.carbs) : '')
  const [fat, setFat] = useState(entry?.type === 'meal' ? String(entry.fat) : '')
  const [minutes, setMinutes] = useState(
    entry?.type === 'exercise' ? String(entry.minutes) : '',
  )
  const [sleepMinutes, setSleepMinutes] = useState(
    entry?.type === 'sleep' ? String(entry.minutes / 60) : '8',
  )
  const [sleepQuality, setSleepQuality] = useState(
    entry?.type === 'sleep' && entry.quality != null ? String(entry.quality) : '',
  )

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const id = entry?.id ?? crypto.randomUUID()

    if (type === 'body') {
      onSave({
        id,
        type,
        date,
        weight: Number(weight),
        ...(bodyFat !== '' ? { bodyFat: Number(bodyFat) } : {}),
        ...(waist !== '' ? { waist: Number(waist) } : {}),
      })
    } else if (type === 'meal') {
      onSave({
        id,
        type,
        date,
        name: name.trim(),
        calories: Number(calories),
        protein: Number(protein || 0),
        carbs: Number(carbs || 0),
        fat: Number(fat || 0),
      })
    } else if (type === 'exercise') {
      onSave({
        id,
        type,
        date,
        name: name.trim(),
        minutes: Number(minutes),
        calories: Number(calories || 0),
        estimated: entry?.type === 'exercise' ? entry.estimated : false,
      })
    } else {
      onSave({
        id,
        type,
        date,
        minutes: Math.round(Number(sleepMinutes) * 60),
        ...(sleepQuality !== '' ? { quality: Number(sleepQuality) } : {}),
      })
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="entry-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">{entry ? '記録を更新' : '新しい記録'}</span>
            <h2 id="modal-title">{entry ? '記録を編集' : '今日の自分を記録しよう'}</h2>
          </div>
          <button className="icon-button" type="button" aria-label="閉じる" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="entry-tabs" role="tablist" aria-label="記録の種類">
          {([
            ['body', '体形', Scale],
            ['meal', '食事', Utensils],
            ['exercise', '運動', Dumbbell],
            ['sleep', '睡眠', Moon],
          ] as const).map(([value, label, Icon]) => (
            <button
              className={type === value ? 'entry-tab is-selected' : 'entry-tab'}
              type="button"
              role="tab"
              aria-selected={type === value}
              key={value}
              onClick={() => setType(value)}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>

        <form className="entry-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>日付</span>
            <input type="date" value={date} max={localDate()} onChange={(event) => setDate(event.target.value)} required />
          </label>

          {type === 'body' ? (
            <>
              <label className="field">
                <span>体重 <small>kg</small></span>
                <input type="number" step="0.1" min="20" max="400" placeholder="例：58.4" value={weight} onChange={(event) => setWeight(event.target.value)} required />
              </label>
              <div className="field-row">
                <label className="field">
                  <span>体脂肪率 <small>%・任意</small></span>
                  <input type="number" step="0.1" min="1" max="75" placeholder="—" value={bodyFat} onChange={(event) => setBodyFat(event.target.value)} />
                </label>
                <label className="field">
                  <span>ウエスト <small>cm・任意</small></span>
                  <input type="number" step="0.1" min="30" max="250" placeholder="—" value={waist} onChange={(event) => setWaist(event.target.value)} />
                </label>
              </div>
            </>
          ) : type === 'sleep' ? (
            <>
              <label className="field">
                <span>睡眠時間 <small>時間</small></span>
                <input type="number" step="0.25" min="0.25" max="24" placeholder="例：7.5" value={sleepMinutes} onChange={(event) => setSleepMinutes(event.target.value)} required />
              </label>
              <label className="field">
                <span>睡眠の質 <small>1〜5・任意</small></span>
                <select value={sleepQuality} onChange={(event) => setSleepQuality(event.target.value)}>
                  <option value="">記録しない</option>
                  <option value="1">1 - よくない</option>
                  <option value="2">2</option>
                  <option value="3">3 - ふつう</option>
                  <option value="4">4</option>
                  <option value="5">5 - よく眠れた</option>
                </select>
              </label>
              <p className="field-hint">日付は起床日として記録します。</p>
            </>
          ) : (
            <>
              <label className="field">
                <span>{type === 'meal' ? '食事の内容' : '運動の内容'}</span>
                <input type="text" maxLength={60} placeholder={type === 'meal' ? '例：鶏むね肉のサラダ' : '例：ウォーキング'} value={name} onChange={(event) => setName(event.target.value)} required />
              </label>
              {type === 'meal' ? (
                <>
                  <label className="field">
                    <span>カロリー <small>kcal</small></span>
                    <input type="number" min="0" max="10000" placeholder="例：420" value={calories} onChange={(event) => setCalories(event.target.value)} required />
                  </label>
                  <div className="field-row three-fields">
                    <label className="field">
                      <span>たんぱく質 <small>g</small></span>
                      <input type="number" min="0" max="1000" placeholder="0" value={protein} onChange={(event) => setProtein(event.target.value)} />
                    </label>
                    <label className="field">
                      <span>炭水化物 <small>g</small></span>
                      <input type="number" min="0" max="1000" placeholder="0" value={carbs} onChange={(event) => setCarbs(event.target.value)} />
                    </label>
                    <label className="field">
                      <span>脂質 <small>g</small></span>
                      <input type="number" min="0" max="1000" placeholder="0" value={fat} onChange={(event) => setFat(event.target.value)} />
                    </label>
                  </div>
                </>
              ) : (
                <div className="field-row">
                  <label className="field">
                    <span>運動時間 <small>分</small></span>
                    <input type="number" min="1" max="1440" placeholder="例：30" value={minutes} onChange={(event) => setMinutes(event.target.value)} required />
                  </label>
                  <label className="field">
                    <span>消費カロリー <small>kcal・任意</small></span>
                    <input type="number" min="0" max="10000" placeholder="—" value={calories} onChange={(event) => setCalories(event.target.value)} />
                  </label>
                </div>
              )}
            </>
          )}

          <div className="modal-actions">
            <button className="button button-quiet" type="button" onClick={onClose}>キャンセル</button>
            <button className="button button-primary" type="submit">
              <Check size={17} />
              {entry ? '変更を保存' : '記録を保存'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

function Dashboard({
  entries,
  syncMessage,
  apiKeyConfigured,
  onEntriesChange,
  loadApiKey,
  saveApiKey,
  removeApiKey,
  onSignOut,
}: DashboardProps) {
  const [now] = useState(() => new Date())
  const [activeView, setActiveView] = useState<View>('all')
  const [modalOpen, setModalOpen] = useState(false)
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null)
  const [aiModalOpen, setAiModalOpen] = useState(false)
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false)
  const [aiApiKey, setAiApiKey] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  function commitEntries(nextEntries: Entry[]) {
    onEntriesChange(nextEntries)
    setActionError(null)
  }

  const today = localDate(now)
  const todaysEntries = entries.filter((entry) => entry.date === today)
  const todaysBody = todaysEntries.find((entry): entry is BodyEntry => entry.type === 'body')
  const bodyEntries = entries
    .filter((entry): entry is BodyEntry => entry.type === 'body')
    .sort((a, b) => a.date.localeCompare(b.date))
  const latestBody = bodyEntries[bodyEntries.length - 1]
  const previousBody = bodyEntries[bodyEntries.length - 2]
  const mealEntries = todaysEntries.filter((entry): entry is MealEntry => entry.type === 'meal')
  const exerciseEntries = todaysEntries.filter((entry): entry is ExerciseEntry => entry.type === 'exercise')
  const todayCalories = mealEntries.reduce((sum, entry) => sum + entry.calories, 0)
  const todayProtein = mealEntries.reduce((sum, entry) => sum + entry.protein, 0)
  const todayExerciseMinutes = exerciseEntries.reduce((sum, entry) => sum + entry.minutes, 0)
  const todaySleep = todaysEntries.find((entry): entry is SleepEntry => entry.type === 'sleep')
  const visibleEntries = [...entries]
    .filter((entry) => activeView === 'all' || entry.type === activeView)
    .sort((a, b) => b.date.localeCompare(a.date))
  const chartEntries = bodyEntries.slice(-7).map((entry) => ({
    ...entry,
    label: `${Number(entry.date.slice(5, 7))}/${Number(entry.date.slice(8, 10))}`,
  }))
  const chartMin = chartEntries.length ? Math.min(...chartEntries.map((entry) => entry.weight)) : 0
  const chartMax = chartEntries.length ? Math.max(...chartEntries.map((entry) => entry.weight)) : 0
  const chartPadding = Math.max((chartMax - chartMin) * 0.3, 1)
  const chartFloor = Math.floor(chartMin - chartPadding)
  const chartCeiling = Math.ceil(chartMax + chartPadding)
  const chartPoints = chartEntries.map((entry, index) => ({
    ...entry,
    x: chartEntries.length === 1 ? 320 : 48 + (index / (chartEntries.length - 1)) * 550,
    y: 145 - ((entry.weight - chartFloor) / (chartCeiling - chartFloor)) * 116,
  }))
  const chartPath = chartPoints.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')

  function openNewEntry() {
    setEditingEntry(null)
    setModalOpen(true)
  }

  function saveEntry(value: Entry) {
    const exists = entries.some((item) => item.id === value.id)
    const nextEntries = exists
      ? entries.map((item) => (item.id === value.id ? value : item))
      : [...entries, value]
    commitEntries(nextEntries)
    setModalOpen(false)
    setEditingEntry(null)
  }

  function saveAiEntries(values: DraftEntry[]) {
    commitEntries([...entries, ...values.map((entry) => ({ ...entry, id: crypto.randomUUID() }))])
    setAiModalOpen(false)
    setAiApiKey(null)
  }

  async function openAiEntry() {
    setActionError(null)
    try {
      const key = await loadApiKey()
      if (!key) {
        setApiKeyModalOpen(true)
        return
      }
      setAiApiKey(key)
      setAiModalOpen(true)
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : '保存済みAPIキーを読み込めませんでした。')
    }
  }

  async function persistApiKey(key: string) {
    await saveApiKey(key)
  }

  async function clearApiKey() {
    await removeApiKey()
  }

  function editEntry(entry: Entry) {
    setEditingEntry(entry)
    setModalOpen(true)
  }

  function deleteEntry(id: string) {
    if (window.confirm('この記録を削除しますか？')) {
      commitEntries(entries.filter((entry) => entry.id !== id))
    }
  }

  function selectView(view: View) {
    setActiveView(view)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={() => selectView('all')} aria-label="Wellnote ホーム">
          <span className="brand-mark"><Leaf size={19} strokeWidth={2.5} /></span>
          <span>wellnote<span className="brand-period">.</span></span>
        </a>

        <div className="sidebar-label">MENU</div>
        <nav className="main-nav" aria-label="メインメニュー">
          {([
            ['all', BarChart3, 'ホーム'],
            ['body', Scale, '体形記録'],
            ['meal', Salad, '食事記録'],
            ['exercise', Dumbbell, '運動記録'],
            ['sleep', Moon, '睡眠記録'],
          ] as const).map(([view, Icon, label]) => (
            <button
              type="button"
              key={view}
              className={`nav-item ${activeView === view ? 'is-active' : ''}`}
              onClick={() => selectView(view)}
            >
              <Icon size={19} strokeWidth={1.8} />
              <span>{label}</span>
              {view === 'all' && activeView === 'all' ? <span className="nav-indicator" /> : null}
            </button>
          ))}
        </nav>

        <div className="sidebar-tip">
          <span className="tip-icon"><Sparkles size={16} /></span>
          <p>小さな記録が、<br />自分を知るきっかけに。</p>
        </div>
        <div className="sidebar-bottom">
          <div className="privacy-badge"><span />記録は暗号化して同期</div>
          <div className="sidebar-version">wellnote <span>v1.0</span></div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb"><span>マイページ</span><span className="breadcrumb-slash">/</span><strong>{viewLabels[activeView]}</strong></div>
          <div className="topbar-right">
            <span className="today-label"><CalendarDays size={15} />{new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }).format(now)}</span>
            <button className="topbar-action" type="button" onClick={() => setApiKeyModalOpen(true)} aria-label="ChatGPT APIキー設定"><KeyRound size={15} /></button>
            <button className="topbar-action" type="button" onClick={onSignOut} aria-label="ログアウト"><LogOut size={15} /></button>
            <div className="avatar" aria-label="マイページ">M</div>
          </div>
        </header>

        <div className="page-content">
          <section className="welcome-row">
            <div>
              <div className="eyebrow welcome-eyebrow"><span className="eyebrow-dot" />YOUR WELLNESS JOURNAL</div>
              <h1>{activeView === 'all' ? <>自分のペースで、<span>整えていこう。</span></> : viewLabels[activeView]}</h1>
              <p className="welcome-description">
                {activeView === 'all'
                  ? '体形・食事・運動・睡眠を記録して、毎日の変化を見つけましょう。'
                  : `${viewLabels[activeView]}を記録して、日々の変化を振り返りましょう。`}
              </p>
            </div>
            <button className="button button-ai-input" type="button" onClick={() => void openAiEntry()}>
              <Bot size={17} />ChatGPT入力
            </button>
            <button className="button button-primary add-button" type="button" onClick={openNewEntry}>
              <Plus size={18} strokeWidth={2.4} />記録を追加
            </button>
          </section>

          {(syncMessage || actionError) && (
            <div className="storage-alert" role="alert">
              <CircleHelp size={17} />
              <span>{actionError ?? syncMessage}</span>
            </div>
          )}

          <section className="summary-grid" aria-label="今日のサマリー">
            <article className="summary-card weight-card">
              <div className="summary-top">
                <span className="summary-icon weight-icon"><Weight size={18} /></span>
                <span className="summary-label">最新の体重</span>
                <button className="summary-more" type="button" onClick={() => selectView('body')} aria-label="体形記録を見る"><ChevronDown size={16} /></button>
              </div>
              <div className="summary-value">
                {latestBody ? <>{latestBody.weight.toFixed(1)}<small>kg</small></> : <span className="summary-empty">— <small>kg</small></span>}
              </div>
              <div className="summary-foot">
                {latestBody && previousBody ? (
                  <span className={latestBody.weight < previousBody.weight ? 'trend trend-down' : latestBody.weight > previousBody.weight ? 'trend trend-up' : 'trend'}>
                    {latestBody.weight < previousBody.weight ? <ArrowDownRight size={14} /> : <ArrowUpRight size={14} />}
                    前回比 {Math.abs(latestBody.weight - previousBody.weight).toFixed(1)} kg
                  </span>
                ) : <span className="muted-foot">{latestBody ? '体形記録を更新しました' : '最初の記録を追加しましょう'}</span>}
                {latestBody && <span className="summary-date">{formatDate(latestBody.date)}</span>}
              </div>
            </article>

            <article className="summary-card meal-card">
              <div className="summary-top">
                <span className="summary-icon meal-icon"><Flame size={18} /></span>
                <span className="summary-label">今日の摂取カロリー</span>
                <span className="summary-day">TODAY</span>
              </div>
              <div className="summary-value">{todayCalories.toLocaleString()}<small>kcal</small></div>
              <div className="summary-foot">
                <span className="muted-foot">{mealEntries.length ? `${mealEntries.length}回の食事` : '食事を記録すると表示されます'}</span>
                {mealEntries.length > 0 && <span className="summary-date">P {todayProtein}g</span>}
              </div>
            </article>

            <article className="summary-card activity-card">
              <div className="summary-top">
                <span className="summary-icon activity-icon"><Activity size={18} /></span>
                <span className="summary-label">今日の運動</span>
                <span className="summary-day">TODAY</span>
              </div>
              <div className="summary-value">{todayExerciseMinutes}<small>分</small></div>
              <div className="summary-foot">
                <span className="muted-foot">{exerciseEntries.length ? `${exerciseEntries.length}件のアクティビティ` : '少しの運動も記録しよう'}</span>
                {exerciseEntries.length > 0 && <span className="summary-date">{exerciseEntries.reduce((sum, item) => sum + item.calories, 0).toLocaleString()} kcal</span>}
              </div>
            </article>

            <article className="summary-card sleep-card">
              <div className="summary-top">
                <span className="summary-icon sleep-icon"><Moon size={18} /></span>
                <span className="summary-label">昨夜の睡眠</span>
                <button className="summary-more" type="button" onClick={() => selectView('sleep')} aria-label="睡眠記録を見る"><ChevronDown size={16} /></button>
              </div>
              <div className="summary-value">
                {todaySleep ? <>{(todaySleep.minutes / 60).toFixed(1)}<small>時間</small></> : <span className="summary-empty">— <small>時間</small></span>}
              </div>
              <div className="summary-foot">
                <span className="muted-foot">{todaySleep?.quality ? `睡眠の質 ${todaySleep.quality}/5` : '起床日に記録します'}</span>
              </div>
            </article>
          </section>

          <section className="dashboard-grid">
            <article className="panel trend-panel">
              <div className="panel-header">
                <div>
                  <div className="panel-kicker"><span className="kicker-line" />BODY TRENDS</div>
                  <h2>体重の推移</h2>
                </div>
                <button className="period-select" type="button" onClick={() => selectView('body')}>
                  直近7回 <ChevronDown size={15} />
                </button>
              </div>
              {chartEntries.length > 0 ? (
                <div className="chart-wrap">
                  <svg className="weight-chart" viewBox="0 0 640 185" preserveAspectRatio="none" role="img" aria-label="直近7回の体重推移">
                    {[29, 87, 145].map((y, index) => {
                      const value = chartCeiling - ((chartCeiling - chartFloor) * index) / 2
                      return (
                        <g key={y}>
                          <line x1="42" x2="620" y1={y} y2={y} stroke="#f0eee9" strokeWidth="1" />
                          <text x="35" y={y + 3} textAnchor="end" fill="#aaa8a1" fontSize="10">{value.toFixed(0)}</text>
                        </g>
                      )
                    })}
                    <path d={chartPath} fill="none" stroke="#719b79" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    {chartPoints.map((point) => (
                      <g key={point.id}>
                        <circle cx={point.x} cy={point.y} r="4" fill="#fff" stroke="#719b79" strokeWidth="2" />
                        <text x={point.x} y="171" textAnchor="middle" fill="#9a9892" fontSize="10">{point.label}</text>
                        <title>{point.label} · {point.weight.toFixed(1)} kg</title>
                      </g>
                    ))}
                  </svg>
                </div>
              ) : (
                <div className="chart-empty">
                  <div className="empty-illustration"><Scale size={23} /></div>
                  <p>体重の変化をここでチェック</p>
                  <span>体形を記録すると、推移がグラフになります。</span>
                  <button type="button" className="text-button" onClick={openNewEntry}>体形を記録する <span>→</span></button>
                </div>
              )}
              {chartEntries.length > 0 && (
                <div className="chart-legend"><span className="legend-dot" />体重 <span className="legend-unit">kg</span></div>
              )}
            </article>

            <article className="panel snapshot-panel">
              <div className="panel-header">
                <div>
                  <div className="panel-kicker"><span className="kicker-line warm-line" />TODAY AT A GLANCE</div>
                  <h2>今日の記録</h2>
                </div>
                <span className="today-chip">{new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric' }).format(now)}</span>
              </div>
              <div className="snapshot-list">
                <div className="snapshot-row">
                  <span className="snapshot-icon food-snapshot"><Utensils size={16} /></span>
                  <div className="snapshot-copy"><strong>食事</strong><span>{mealEntries.length ? `${mealEntries.length}件の記録` : 'まだ記録がありません'}</span></div>
                  <strong className="snapshot-number">{todayCalories.toLocaleString()}<small> kcal</small></strong>
                </div>
                <div className="snapshot-row">
                  <span className="snapshot-icon move-snapshot"><Footprints size={17} /></span>
                  <div className="snapshot-copy"><strong>運動</strong><span>{exerciseEntries.length ? `${exerciseEntries.length}件の記録` : 'まだ記録がありません'}</span></div>
                  <strong className="snapshot-number">{todayExerciseMinutes}<small> 分</small></strong>
                </div>
                <div className="snapshot-row">
                  <span className="snapshot-icon body-snapshot"><Heart size={16} /></span>
                  <div className="snapshot-copy"><strong>体形</strong><span>{todaysEntries.some((item) => item.type === 'body') ? '今日の記録あり' : 'まだ記録がありません'}</span></div>
                  <strong className="snapshot-number">{todaysBody?.weight.toFixed(1) ?? '—'}<small> kg</small></strong>
                </div>
                <div className="snapshot-row">
                  <span className="snapshot-icon sleep-snapshot"><Moon size={16} /></span>
                  <div className="snapshot-copy"><strong>睡眠</strong><span>{todaySleep ? '昨夜の記録あり' : 'まだ記録がありません'}</span></div>
                  <strong className="snapshot-number">{todaySleep ? (todaySleep.minutes / 60).toFixed(1) : '—'}<small> 時間</small></strong>
                </div>
              </div>
              <button className="snapshot-add" type="button" onClick={openNewEntry}><Plus size={16} />今日の記録を追加</button>
            </article>
          </section>

          <section className="panel records-panel">
            <div className="records-heading">
              <div>
                <div className="panel-kicker"><span className="kicker-line lilac-line" />YOUR JOURNAL</div>
                <h2>{activeView === 'all' ? '最近の記録' : `${viewLabels[activeView]}の一覧`}</h2>
              </div>
              <div className="records-heading-right">
                <span className="record-count">{visibleEntries.length}件</span>
                <button className="button button-outline" type="button" onClick={openNewEntry}><Plus size={16} />記録する</button>
              </div>
            </div>

            {visibleEntries.length > 0 ? (
              <div className="record-list">
                {visibleEntries.slice(0, 8).map((entry) => {
                  const icon = entry.type === 'body' ? <Scale size={18} /> : entry.type === 'meal' ? <Utensils size={18} /> : entry.type === 'exercise' ? <Dumbbell size={18} /> : <Moon size={18} />
                  const label = entry.type === 'body' ? '体形' : entry.type === 'meal' ? '食事' : entry.type === 'exercise' ? '運動' : '睡眠'
                  const detail = entry.type === 'body'
                    ? `${entry.weight.toFixed(1)} kg${entry.bodyFat != null ? ` · 体脂肪 ${entry.bodyFat}%` : ''}${entry.waist != null ? ` · ウエスト ${entry.waist} cm` : ''}`
                    : entry.type === 'meal'
                      ? `${entry.calories.toLocaleString()} kcal · P ${entry.protein}g / C ${entry.carbs}g / F ${entry.fat}g${entry.estimated ? ' · AI推定' : ''}`
                      : entry.type === 'exercise'
                        ? `${entry.minutes} 分${entry.calories > 0 ? ` · ${entry.calories.toLocaleString()} kcal` : ''}${entry.estimated ? ' · AI推定' : ''}`
                        : `${Math.floor(entry.minutes / 60)}時間${entry.minutes % 60 ? ` ${entry.minutes % 60}分` : ''}${entry.quality ? ` · 睡眠の質 ${entry.quality}/5` : ''}`
                  const title = entry.type === 'body' ? '体重を記録' : entry.type === 'sleep' ? '睡眠を記録' : entry.name
                  return (
                    <article className="record-row" key={entry.id}>
                      <span className={`record-icon ${entry.type}-record`}>{icon}</span>
                      <div className="record-main">
                        <div className="record-title-line"><strong>{title}</strong><span className={`record-type ${entry.type}-type`}>{label}</span></div>
                        <span className="record-detail">{detail}</span>
                      </div>
                      <span className="record-date">{formatDate(entry.date)}</span>
                      <div className="record-actions">
                        <button className="record-action" type="button" onClick={() => editEntry(entry)} aria-label={`${title}を編集`}><Settings2 size={16} /></button>
                        <button className="record-action delete-action" type="button" onClick={() => deleteEntry(entry.id)} aria-label={`${title}を削除`}><Trash2 size={16} /></button>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="records-empty">
                <div className="records-empty-icon"><CalendarDays size={20} /></div>
                <div><strong>記録はまだありません</strong><span>最初の記録を追加して、毎日の変化を残しましょう。</span></div>
                <button className="text-button" type="button" onClick={openNewEntry}>記録を追加 <span>→</span></button>
              </div>
            )}
          </section>

          <footer className="page-footer">
            <span><Leaf size={14} />自分のペースで、心地よい習慣を。</span>
            <span>{syncMessage || '記録は暗号化してクラウドへ同期されます'}</span>
          </footer>
        </div>
      </main>

      {modalOpen && (
        <EntryModal
          entry={editingEntry}
          initialType={activeView}
          onClose={() => {
            setModalOpen(false)
            setEditingEntry(null)
          }}
          onSave={saveEntry}
        />
      )}
      {aiModalOpen && (
        <AiEntryModal
          today={today}
          apiKey={aiApiKey ?? ''}
          onClose={() => {
            setAiModalOpen(false)
            setAiApiKey(null)
          }}
          onSave={saveAiEntries}
        />
      )}
      {apiKeyModalOpen && (
        <AiKeyModal
          hasSavedKey={apiKeyConfigured}
          onClose={() => setApiKeyModalOpen(false)}
          onSave={persistApiKey}
          onRemove={clearApiKey}
        />
      )}
    </div>
  )
}

export default Dashboard
