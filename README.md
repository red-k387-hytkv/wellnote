# wellnote

体形・食事・運動・睡眠を記録する、日本語のウェルネスノートです。スマートフォンとPCに対応したPWAで、アカウント間のデータ分離、端末側暗号化、複数端末同期、オフライン時の後同期を備えます。

## Features

- 体重、体脂肪率、ウエストの記録と体重推移グラフ
- 食事とカロリー・たんぱく質・炭水化物・脂質の記録
- 運動内容、時間、消費カロリーの記録
- 起床日ごとの睡眠時間・睡眠の質の記録
- ChatGPT入力、内容を確認してから保存
- Supabase Authによるメール・パスワード認証とユーザーごとのRLS
- 記録とOpenAI APIキーはAES-GCMで端末暗号化してからSupabaseへ保存
- パスワードを忘れた場合に使う一度だけ表示の復旧キー
- 暗号化された端末キャッシュと、オンライン復帰時の同期
- インストール可能なPWA。初回表示後はアプリ本体をオフラインで利用可能

## Local development

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

`.env.local` にSupabaseのURLと公開用キーを設定します。秘密の `service_role` キーはアプリやGitHub Actionsへ設定しないでください。

```text
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
```

## Supabase setup

1. Supabaseでプロジェクトを作成します。
2. SQL Editorで [`supabase/migrations/20260101000000_wellnote_encrypted_data.sql`](./supabase/migrations/20260101000000_wellnote_encrypted_data.sql) を実行します。
3. AuthenticationでEmail/Passwordを有効にします。メール確認を有効にする場合は、利用するメール送信設定も確認してください。
4. AuthenticationのURL設定に、ローカル開発URLと公開URLを追加します。
   - `http://localhost:5173`
   - `https://red-k387-hytkv.github.io/wellnote/`
5. SupabaseのProject URLと公開用のpublishable/anon keyを、GitHubリポジトリの Settings → Secrets and variables → Actions → Variables に登録します。
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
6. GitHub Pagesの公開元を `GitHub Actions` に設定し、`main` へpushするかワークフローを手動実行します。

公開用キーはクライアントに含まれる前提です。アクセス制御はRLSで行います。秘密の `service_role` キーを公開変数やフロントエンドへ設定してはいけません。

## Encryption and recovery

アカウントごとにランダムなデータ暗号化キーを作成し、パスワード由来の鍵と復旧キーでラップします。新しいパスワードは12文字以上が必要です。記録、端末キャッシュ、ChatGPT APIキーはデータ暗号化キーで暗号化してから保存します。APIキーはChatGPT入力時のみ復号し、入力文とともにOpenAIへ送信します。OpenAI APIの利用料金はChatGPTの月額プランとは別です。

復旧キーは作成時に一度だけ表示されます。パスワードと復旧キーの両方を失うと、運営者を含め誰も暗号化データを復旧できません。必ず安全な場所に保管してください。

ブラウザー内の記録キャッシュと同期待ちデータも暗号化されます。オフライン中の変更は端末に保存され、オンライン復帰時に同期されます。旧版の `localStorage` 記録がある場合、ログイン後に暗号化して移行するか選択できます。

## Privacy notes

- RLSにより、通常のアプリ利用では各ユーザーが自分の行だけを操作できます。
- SupabaseのDB管理者には、ユーザーID、暗号文、行数、更新時刻などのメタデータは見えますが、暗号化された記録本文やAPIキーは見えません。
- この方式はDB内の暗号文を保護するものです。アプリ配信者が将来フロントエンドコードを改変すれば、以後の入力を傍受できる可能性があります。配信元と公開コードも確認してください。
- ChatGPT入力で送る文章とAPIキーはOpenAIに送信されます。記録案は確認後に保存します。
- 本アプリは日々の記録を整理するためのツールであり、医療上の助言や診断を行うものではありません。

## Build and checks

```powershell
npm run build
npm run lint
npm test
```
