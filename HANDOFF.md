# 引き継ぎ資料（2026-12-27 時点）

次のセッションの最初に、このファイルと `pfc-memo-updated.zip`（または展開済みのリポジトリ）を渡してください。
ユーザーの決定・要望の履歴は、メモリの `/areas/pfc-app.md` にも残っています（ここには「コードの状態」と「次にやること」を書きます）。

## 0. 最初にやること

1. zip を展開し、`npm install --no-save jsdom`（テスト用。サンドボックスが入れ替わるたびに必要）。
2. `node scripts/run-all-tests.js` を実行する。**`npm test` は使わない**: `&&` でつないであり、7番目の `strength.test.js`（日付依存で2件失敗）で止まって、残り25ファイルが実行されない。`run-all-tests.js` は最後まで走り、失敗だけまとめて表示する（部分実行: `node scripts/run-all-tests.js ai- search`）。
3. 期待される結果: 35/36 ファイルが成功。失敗は `strength.test.js` の2件だけ（§6）。
4. 変更は**まだコミットされていません**（ベース: `baa53b2` 2026-12-07 "large update"）。`git diff --stat` で確認 → コミット → push → Netlify でデプロイ。デプロイ後はハードリロード（Service Worker の古いキャッシュを避ける。`sw.js` の `__BUILD_TS__` は `node build.js` がビルド時に置換する）。
5. デプロイ後に、実際のGeminiで §5 の「未検証」を確認する（ここがいちばん重要）。

## 1. プロジェクトの概要

- 食事・運動・筋トレ・体重推定を記録する日本語のPWA（pfc-memo）。ビルド工程の無い単一ページ構成。
- 主なファイル: `app.js`（約7,800行・本体）、`index.html`（UI・CSS）、`foods-db.js`（内蔵食品DB 806品）、`strength-model.js` / `glycogen-model.js` / `mood-model.js`（計算モデル）、`sw.js`、`build.js`、`tests/`（jsdom）、`scripts/`、`docs/`。
- 本番は **Netlify**。アプリは `/.netlify/functions/ai-chat` を呼ぶ。`api/ai-chat.js`（Vercel用）は同内容の複製なので、**AI関数を直すときは両方を同じように直す**。
- 環境変数: `GEMINI_API_KEY`、`APP_ACCESS_TOKEN`（任意）、`GEMINI_FALLBACK_MODEL`（既定 `gemini-2.5-flash-lite`、`none` で無効）、`AI_RETRY_DELAY_MS`（既定700）、`AI_FUNCTION_TIMEOUT_SEC`。関数の制限時間は約10秒（待機は約8.5秒で打ち切る）。
- Firebase（Firestore + Google認証）でクラウド同期。1ドキュメントの上限は `CLOUD_DOC_MAX_BYTES`（約977KB。表示は `CLOUD_LIMIT_KB`）。

## 2. このセッションで入れた変更

関数名・変数名で検索できます（行番号は変わるので書きません）。各項目にテストがあります。

### AI通信まわり（`netlify/functions/ai-chat.js` / `api/ai-chat.js` と、`app.js` の `aiPost` `sendAiMessage`）
- **role**: 関数の実行結果（functionResponse）は `role:'user'`（`'function'` は400）。サーバー側でも旧形式を読み替え。
- **503/500/502**: サーバーで 0.7秒待って主モデルを再試行 → 代替モデル。**429** は代替モデルへ直行。時間は `deadline` 内。成功時の付帯情報 `model` / `fallback` / `attempts` / `tried`。アプリ側も JSON の503なら `AI_BUSY_RETRY_MS`(2500) 待って1回だけ再試行。復旧したときは `noteAiRecovery` がエラーログに記録。
- **thoughtSignature**（本番で「missing a thought_signature」の400が出た原因）: サーバーが `functionCall` の `thoughtSignature` をアプリに返し、アプリは `workingMessages` の functionCall と同じ part に戻す。署名は発行モデルでしか使えないので、**関数のやりとりの途中は `pin_model` で同じモデルに固定し、代替モデルへ切り替えない**。
- **操作コマンドが「関数」として呼ばれた**場合: `aiFunctionCallToCommandText` が、引数が揃っていれば（`add_custom_food` は cal 必須、`add`/`replace` は meal+items、`replace` は日付必須、`add_combo_food` は材料つき）コマンドとして実行。削除系や不足は従来どおり出し直させる。
- **時間切れ（504等）** → 軽量モード再試行（`AI_LITE_NOTE`）。この注記に「小分けにして、残りは continue に書く」指示を追加済み。

### 長い作業の分割実行（自動継続）— `sendAiMessage(autoArg)`
- AIは最初の一部だけコマンドにして、JSON最上位に `"continue": "残りの作業"` を付ける。アプリは結果を反映したあと、最新データで「【自動継続 n/6】…」を自動送信。`AI_AUTO_MAX=6`、`_aiAuto {round, cancel}`、`aiContinueNote`、`cancelAiAuto`、`nextAuto`。
- 止まる条件: continue なし／その回でデータが変わらなかった／上限／「⏹ 中断」。コマンドが無い応答の continue は無視。各回ごとにバックアップ。
- プロンプトの「【長い作業の分割実行（continue）】」に1回の目安（記録8件・食品登録3品・編集/運動/筋トレ8件）。

### 新しいAIコマンド（`AI_COMMAND_TYPES` は30種。説明は `systemPrompt`（`sendAiMessage` 内のテンプレート）の番号付きリスト）
- **運動**: `add_exercise` / `edit_exercise` / `delete_exercise`（cal 優先、なければ METs×プロフィール体重×時間。種目名が `EXERCISE_TYPES` に当てはまれば METs 自動。筋トレ由来の `auto:'strength'` は変更・削除不可。削除は id/日付/種目名のいずれか必須）。ヘルパー: `aiExerciseKcal` `aiFindExercises` `nextExerciseId`。
- **筋トレのセット**: `add_strength` / `edit_strength` / `delete_strength`（`sets:[{kg,reps,rir,count}]`、kg必須、種目は key か name で内蔵35種に当てはめ、複数候補は推測せず拒否、その他種目は `muscles` 付きで custom 登録）。変更した日は `syncStrengthCalories` で運動記録への自動計上をやり直す。ヘルパー: `aiResolveStrengthEx` `aiParseSets` `aiFindStrength` `aiStrengthRefText`（種目key・部位keyを `StrengthModel` から生成してプロンプトに載せる）。
- **量の一括調整** `scale_entries`: `names`（部分一致）+ `from/to`（または date/dates）+ `meal` + `target_total`（合計に正規化）か `factor`。`aiScaleEntries` / `aiDistributeAmounts`（最大剰余法で丸めても合計がぴったり。整数→1、小数→0.1、単位つき→0.5刻み。単位が混ざる食品は拒否）。栄養値の再計算は既存の `scaleEntryFromSnap`。
- **AIの文脈 `buildFullContext`**: 筋トレ記録に `id:` と日付(ISO)を付与（運動記録は元から `id:` 付き。日付は「12/24(木)」形式のまま）／「【食品別の合計（直近14日）】」を追加（AIの暗算の誤りを防ぐ。実際に枝豆・コーンの合計を取り違えた）。
- **バックアップ/復元**（`takeAiBackup` / `restoreAiBackup`）に `exercises` と `strengthLog` を追加。`aiStateSig` にも含める（含めないと「データが変わらなかった」と誤判定される）。
- `edit_custom_food` に `updates.values_per`（その値が何g/mlあたりか）を追加し、`per` あたりに換算。結果表示に変更前後の基準を出す。`search_food_db` は「1食分」も返す。

### 検索
- **並び順**: `rankFoods` / `searchScore`。名前の完全一致120 > 読みの完全一致110 > 前方一致100 > 名前に含む90 > …。強い一致(90以上)があるときは60未満を出さない。同点は 直近120日の使用回数（`foodUsageCounts`）> カスタム/複合 > 名前の短い順 > DB順。飛び飛び一致は3文字以上で入力の2倍以内の範囲だけ。濁点無視の照合は3文字以上の入力だけ。`search_food_db`（AI）も同じ `rankFoods`。
- **日本語以外の名前**: `normalize` を NFKC＋ラテン文字のアクセント除去に。`compactSearch`（空白・記号を無視）、語順違いの語AND一致（76点）。`normFoodName` も NFKC（アクセントは区別したまま）。AIには、日本語以外の名前の食品は `yomi`（カタカナ）と日本語 `tags` を付けさせる。

### 画面・その他
- **食事のクリア**: 各食事の見出しに「クリア」、食事ブロックの最後に「この日の食事を全部クリア」。`clearMeal` / `clearDay` / `clearEntries`（確認ダイアログ + 8秒の「元に戻す」。元の位置に復元）。
- **実質カロリー機能を廃止**（八訂は食物繊維を2kcal/gで算入済みで、さらに引くと二重になるため）。画面のカード・CSVの実質列（`net_cal` ほか）を削除。糖質（`net_carb`）は別機能なので残している。
- **クラウド**: 起動時の読み込み失敗は 3/8/20/45秒後に自動再試行（`PULL_RETRY_MS`、`schedulePullRetry`）。再試行中は手元の古いデータでクラウドを上書きしないよう保存を保留（`_pullFailedAtStart`、`releasePullHold`）。容量警告に内訳と増加ペースを付けた。UI表示の「上限」を実際の判定値に統一。
- **エラーログ** `logError`: 同じ内容（10分以内）は1行にまとめて「×回数」、詳細は1,500文字まで。読み込み失敗は「クラウド読み込み」として記録。

### 追加・変更したテスト（すべて `package.json` の test 連鎖に登録済み）
`ai-resilience`(57) `edit-basis`(10) `search-ranking`(19) `i18n-names`(24) `ai-exercise`(34) `clear-meals`(21) `ai-strength`(39) `ai-scale`(34) `ai-auto-continue`(18)。修正: `csv-export` `keep-add` `net-carb`。
READMEの「AI」の節に、上の各機能の仕様を書いてあります。

## 2-2. 2026-12-27 のセッション: 操作機能の拡充（第1弾）

- AIコマンド追加（計24種）: `edit_entry`（量・日付・食事区分・時刻・名前・栄養値）、`copy_entries`（別の日・区分へコピー）。共通処理は `aiSelectEntries` / `cloneEntries`。
- 手動コピー（`copyMeal`、`executeCopyDay`）に「元に戻す」を追加（`offerCopyUndo`。足した分だけ消し、上書き分を戻す）。
- AIバックアップを IndexedDB（`pfcAiBackups`）に保存（`loadAiBackups` / `persistAiBackups`）。一覧の「復元」は確認ダイアログ + 直前の状態を「復元前」に保存（`confirmRestoreAiBackup`）。
- テスト: `tests/entry-ops.test.js`。全33ファイル中32が成功（`strength.test.js` の既知の2件のみ失敗）。
- 未検証: 実際のGeminiが2コマンドを選ぶか。実ブラウザの IndexedDB（テストは代用実装）。

## 2-3. 操作機能の拡充（第2弾・2026-12-27）

- Gemini関数に `search_log`（全期間の記録検索、読み取り専用。`searchLogForAi`）を追加。**両方の ai-chat.js の再デプロイが必要**。
- AIコマンド追加（計27種）: `edit_combo_food`（材料の add/remove/set_amount/replace、改名、カテゴリ）、`duplicate_food`、`set_food_category`（カスタム・複合のみ）。
- `search_food_db` の結果に複合食品の材料を表示。
- テスト: `tests/log-and-fooddb.test.js`。全34ファイル中33が成功。実際のGeminiでは未検証。

## 2-4. 操作機能の拡充（第3弾・2026-12-27）

- AIコマンド追加（計30種）: `log_body`（歩数・体重）、`log_mood`（朝夜の調子）、`set_goal`（目標）。バックアップと `aiStateSig` に `bodyState()` を追加。体重・目標を変えたら設定画面の欄も更新する（`saveBodyProfile`。欄の値で書き戻されるため）。
- 記録タブの複数選択（`toggleSelectMode` / `applySelection`、`#selectBar`）。移動・コピー・削除、いずれも「元に戻す」あり。選択中はドラッグ無効。
- テスト: `tests/body-and-select.test.js`。全35ファイル中34が成功。360px幅のChromiumで選択画面を確認。実機と実際のGeminiは未検証。
- 予定していた第1〜3弾は完了。

## 2-5. 音声入力（2026-12-27）

- AI入力欄の 🎤（`toggleVoiceInput`）。Web Speech API、`ja-JP`。認識結果は入力欄に入れるだけで自動送信しない。非対応・無反応(10秒)はキーボードの音声入力を案内。
- テスト: `tests/voice-input.test.js`（音声認識は代用実装）。全36ファイル中35が成功。**実機では未検証**（特にiPhoneのホーム画面アプリは対応が不安定という報告あり）。
- 使えない場合の代案（未実装）: MediaRecorderで録音して Gemini に音声を送る。関数の約10秒制限と送信サイズに注意。

## 3. ユーザーの決定（メモリにも記録済み）

- 実質カロリー機能は廃止。カスタムDBの食物繊維kcal基準のそろえ直しはしない（このまま使う）。
- 食事のクリアは「食事ごと」と「1日まるごと」の両方。
- タイムアウトしそうなAIタスクは、何回かの応答に分けて進める（自動継続で実装済み）。
- 「運動の設定」は運動記録の追加・修正・削除と解釈して実装し、続けて筋トレのセット記録も対応した。プロフィールの活動レベルなど「別の設定項目」のAI操作は未確認（§4）。

## 4. 未対応・候補（ユーザーが明確に依頼していないもの）

- すでに登録済みの日本語以外の名前の食品に、AIで `yomi` / `tags` を付ける機能（提案のみ。回答なし）。
- プロフィール（年齢・身長・活動レベルなど）のAI操作。
- 日本語⇔英語の言い換え（ホエイ⇔whey など）。今は `tags` / `en` に書いた語でのみ当たる。
- 関数の制限時間の延長（Netlifyの設定。README記載の最大26秒など）、またはストリーミング方式（サーバー側の作り直しが必要）。
- 食物繊維が未入力のカスタム食品37品の点検リスト（提案したが、ユーザーは「何もせず」を選んだ。再提案しない）。

## 5. 未検証（実際のGemini・実機での確認が必要）

サンドボックスでは本物のGeminiに接続できないため、次はテストの偽サーバーでしか確認していません。
- thoughtSignature の返送で、本番の400（`missing a thought_signature`）が解消すること。署名を厳密に検証する偽Geminiでの結合テストは通っている。
- AIが `continue` を正しく付けること（付けすぎ・付け忘れ）。目安の件数が適切か。
- AIが `scale_entries` を選ぶこと（以前は `replace` で書き直して時間切れ）。AIの暗算ミスが「食品別の合計」で減ること。
- AIが運動・筋トレの依頼を `add_exercise` / `add_strength` に振り分けること（筋トレを二重計上しないこと）。
- 新しいボタン（食事のクリア）の見た目。特に狭いスマホで、食事の見出しが折り返しても崩れないこと。
- 代替モデル（flash-lite）の応答品質。

## 6. 既知の問題

- `tests/strength.test.js` の2件（「eval card shows trained muscles + range」「deficit shown in card note, with fat tile and no-bf caveat」）が失敗する。**今回の変更を戻した状態でも再現する**（日付・時刻依存のテスト。12/11までは後者の1件のみ、12/12以降は2件）。原因は未調査。アプリの不具合かテストの前提のずれかは未確認。
- `tests/amount-sheet.test.js` と `tests/combo-from-log.test.js` は `npm test` の対象外で、古い（存在しない関数を参照する）テスト。直す場合は先に中身を確認する。
- 内蔵DB・カスタム食品の kcal は、食物繊維の扱いが2kcal/g型と4kcal/g型で混在している（逆算の誤差が大きく食品ごとの判定はできない）。実害は数%以内。DBは変更しない決定。

## 7. 進め方のメモ

- ユーザーは日本語。納品は、修正済みの全体の zip（`pfc-memo-updated.zip`）と差分の patch（`errorlog-fixes.patch`。ベース `baa53b2` からの全差分＋新規テスト）を `/mnt/user-data/outputs` に置いて提示している。
- 変更ごとに jsdom のテストを足し、**修正前のコードで同じテストが落ちること**も確認する（テストが本当に効いているかの確認）。出力に日本語を含む行を `cut -c` で切ると壊れるので、Python で処理する。
- サンドボックスは入れ替わることがある（作業フォルダと `node_modules` が消える）。`/mnt/user-data/outputs` の zip から復元できる。
- 食品・名前・数値を扱う変更では、ユーザーの実データ（`pfc_fooddb_*.json` など）を読んで裏付けを取ってから提案してきた。
