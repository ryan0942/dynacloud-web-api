> ⚠️ **migration 歷史不完整**（2026-11-23 發現）：`prisma/migrations/` 少了後來直接改 DB 的變更（`Banner`、`CompanyInfo` 的 `zh_*`/`en_*`、`showInZh`/`showInEn`、`PrivacyPolicy` 表）。補上 baseline migration 之前：
> - 用下面的 `migrate deploy` 初始化空的 DB，會得到錯的結構。新環境請匯入 DB dump：production 用正式環境最新的 dump（`mariadb-dump --single-transaction --routines --triggers`），本機和測試環境可以用 monorepo 根目錄的 `data.sql`。
> - 不要執行 `prisma migrate dev`、`prisma db push`。
>
> 詳見 monorepo 的 `todo.md` #11。

## 初始化資料庫
### step1 初始化 Prisma 並同步 Schema
```shell
  npx prisma migrate deploy
```

### step2 執行預設資料注入
```shell
  pnpm seed
```

### step3 生成 Prisma Client
```shell
  npx prisma generate
```


## 生成 Prisma Migration
### step1 設定 ./prisma/schema.prisma
```prisma

model Contact {
  id        Int       @id @default(autoincrement())
  name      String
  email     String?
  phone     String?
  address   String?
  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt
}
```

### step2 生成 Migration 檔案
```shell
  npx prisma migrate dev --name XXXXXX (ex: AddContactTable)
```

### step3 重新生成 Prisma Client
```shell
  npx prisma generate
```

## 使用 Nest 建立 module
```shell
nest generate modeule xxx
```

## 使用 Nest 建立 service
```shell
nest generate service xxx
```

## 使用 Nest 建立 Controller
```shell
nest generate controller xxx
```

## Docker image（build 與部署）

### 原則：image 裡不放任何設定和 secret

- 設定全部在**執行時**由 compose 的 `environment` 提供。同一個 image 可以同時用在 staging 和 production。
- `.dockerignore` 排除了 `.env`、`env`、`gcs-key*.json`。Dockerfile **不要** `COPY .env`，也不要用 `ARG` / `ENV` 傳 secret：`ARG` 的值會留在 `docker history`，`ENV` 會留在 image 設定裡，任何能 pull 這個 image 的人都看得到。
- 如果 build 時真的需要 secret（例如安裝私有套件），用 BuildKit 的 `RUN --mount=type=secret`，不要用 `ARG`。

### 一般做法：用 monorepo 的腳本

腳本放在 monorepo 根目錄的 `deploy/`，**不在這個 repo 裡**。腳本會用 `git archive` 匯出 HEAD 再 build，所以沒 commit 的修改和本機的 `.env` 都不會被打包進去。

事前準備：Docker Desktop、Git Bash（Windows）、gcloud（先執行 `gcloud auth login`、`gcloud auth configure-docker asia-east1-docker.pkg.dev`）。

```bash
# 在 monorepo 根目錄執行
# production：build 並 push 到 Artifact Registry（HEAD 必須已經 push 到 origin/master），結束時會印出上線指令
bash deploy/production/build-images.sh api
bash deploy/production/release.sh api=<tag>

# staging：只 build，不 push；需要本機的 deploy/staging/.env（含 secret，不在任何 repo 裡，以 staging VM 的 /var/www/.env 為準）
bash deploy/staging/build-images.sh api
docker push asia-east1-docker.pkg.dev/dynacloud/web/api:<tag>
```

- tag 是 commit hash 的前 12 碼。api 的 image 兩個環境共用，build 一次就夠了。
- 同一個 commit 重新 build 會覆蓋 registry 上同名的 tag。
- 完整步驟（上線、驗證、還原）見 monorepo 的 `deploy/production/DEPLOY.md`、`deploy/staging/README.md`。
- **image 啟動時不會跑 Prisma migration**（`CMD` 是 `npm run start:prod`，也就是 `node dist/src/main`）。commit 裡有新的 `prisma/migrations/*` 時，部署前要另外套用，見 `deploy/production/DEPLOY.md` 的「DB schema 變更」。

### 手動 build（沒有 monorepo 的腳本時）

```bash
# 在這個 repo 的根目錄執行。工作目錄裡沒 commit 的修改也會被打包進去，正式部署前先確認是乾淨的 checkout
TAG=$(git rev-parse --short=12 HEAD)
docker build --platform linux/amd64 -t asia-east1-docker.pkg.dev/dynacloud/web/api:$TAG .
docker push asia-east1-docker.pkg.dev/dynacloud/web/api:$TAG
```

VM 是 amd64，所以一定要加 `--platform linux/amd64`（尤其是在 Apple Silicon 上 build 時）。

### 執行時需要的環境變數

| 變數 | 說明 |
|---|---|
| `DATABASE_URL` | `mysql://user:password@db:3306/dynacloud` |
| `JWT_SECRET` | 必須設定，沒設定（或是空字串）時 api 啟動會失敗（`src/auth/jwt-secret.ts`）。不要和後台的 `NEXTAUTH_SECRET` 用同一個值 |
| `GCS_BUCKET`、`GCP_PROJECT_ID` | 上傳用的 bucket。認證用 VM service account 的 ADC，不需要金鑰檔。上傳的類型與大小限制見 `src/upload/upload-file-types.ts` |
| `PORT` | 容器內的 port，compose 設為 `4000` |
| `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`SMTP_FROM`、`CONTACT_NOTIFY_EMAIL` | 聯絡表單的通知信，沒有設定就不會寄信 |
| `RECAPTCHA_SECRET_KEY` | 必須設定，沒設定（或是空字串）時 api 啟動會失敗。聯絡表單 reCAPTCHA 的 secret key，和前台的 site key 成對，見 `src/recaptcha/recaptcha.service.ts`。本機、staging 用 Google 公開的測試 secret `6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe`（任何 token 都會通過） |
| `THROTTLE_TRUSTED_IPS`、`TRUST_PROXY_HOPS` | 限流設定，見 `src/common/utils/throttle.ts` |
| `SWAGGER_ENABLED` | 設成 `true` 才開啟 Swagger（`/api-docs`）。本機、staging 設 `true`；production 不設定（關閉） |
| `FRONT_REVALIDATE_URL`、`REVALIDATE_SECRET` | 選填。登入後的寫入成功時，通知前台清除快取（`src/front-cache/`）。密鑰和前台的相同；沒設定時前台最慢等 60 秒快取過期才更新 |
| `LOGIN_MAX_FAILURES`、`LOGIN_LOCK_MINUTES` | 登入鎖定：同一帳號連續失敗幾次就鎖幾分鐘，預設 5 次、15 分鐘，見 `src/auth/login-attempts.service.ts`。兩個環境的 compose 都沒有設定（用預設值） |

新增環境變數時，staging 和 production 的 compose 都要一起加，並更新 `env.example`。production 的 compose 就是 monorepo 的 `deploy/production/docker-compose.yml`（2026-12-09 起和 VM 上的 `/var/www/docker-compose.yml` 完全相同）：改這份再傳到 VM；值是 secret 的話寫成 `${變數}`，值放在 VM 的 `/var/www/.env`，並更新 `deploy/production/env.example`。做法見 `deploy/production/DEPLOY.md` 的「改 compose 設定」。

### build 完之後確認 image 裡沒有 secret

```bash
IMG=asia-east1-docker.pkg.dev/dynacloud/web/api:<tag>
docker image inspect $IMG --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -iE 'secret|password|database_url'  # 應該沒有輸出
docker history --no-trunc --format '{{.CreatedBy}}' $IMG | grep -iE 'secret|password'                                   # 應該沒有輸出
MSYS_NO_PATHCONV=1 docker run --rm --entrypoint ls $IMG -a /app | grep -E '^\.env$|^env$|gcs-key'                         # 應該沒有輸出
```

在 Git Bash 執行時，`MSYS_NO_PATHCONV=1` 可以避免 `/app` 被轉換成 Windows 路徑。
