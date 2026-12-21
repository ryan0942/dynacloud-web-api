import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/*
 * reCAPTCHA（v2 勾選框）的後端驗證（todo.md #4）
 *
 * 前台只用 token 決定按鈕能不能按，任何人都能直接 POST /contact，所以要由 API 向 Google 確認 token。
 * - RECAPTCHA_SECRET_KEY 沒設定時 api 啟動失敗（比照 JWT_SECRET），不會在忘了設定時變成沒有驗證
 * - 本機、staging 用 Google 的測試 secret：任何 token（包含空字串）都會通過
 * - token 不對、過期、已經用過 → 400；連不到 Google、逾時、secret 設定有誤 → 503（一律不放行）
 * - 不帶 remoteip：前台在伺服器端呼叫 API，API 看到的來源是 VM，不是訪客
 * - secret 錯誤時，Google 對假 token 只回 invalid-input-response（2026-12-15 實測），
 *   所以用假 token 測不出 secret 對不對，部署後要從官網實際送一筆確認
 * - 免費額度用完時 Google 會「fail open」：回 success:true，但帶固定的 score 0.9 和「Over free quota.」訊息
 *   （https://docs.cloud.google.com/recaptcha/docs/verify ）。這種回應當成無法驗證（503），見 quotaFailOpenReason()
 */

export const SITEVERIFY_URL = 'https://www.google.com/recaptcha/api/siteverify';
const TIMEOUT_MS = 5000;

/** 代表我們的 secret 設定有問題（不是訪客的 token 有問題）的錯誤代碼 */
const CONFIG_ERROR_CODES = ['missing-input-secret', 'invalid-input-secret'];

interface SiteverifyResponse {
  success: boolean;
  challenge_ts?: string;
  hostname?: string;
  score?: number;
  'error-codes'?: string[];
}

/**
 * success:true 的回應是不是「額度用完、Google 直接放行」，是的話回傳原因，正常的回應回 null。
 *
 * 免費額度（每月 10,000 次）用完又沒開 billing 時，Google 一律回 success:true、固定的 score 0.9，
 * 加上「Over free quota.」訊息。文件沒寫訊息放在哪個欄位，也沒有對應的 error-codes，所以三種跡象都算：
 * - 有 score：我們用的是 v2 勾選框，正常的回應只有 success、challenge_ts、hostname（2026-12-16 用 Google 測試 key 實測）
 * - success 卻帶 error-codes
 * - 任何欄位的文字提到 quota
 * 誤判的代價是表單暫時送不出去（503，log 會記錄 Google 的回應）；漏判的代價是到月底任何假 token 都能通過。
 */
export function quotaFailOpenReason(result: SiteverifyResponse): string | null {
  if (result.score !== undefined) {
    return `v2 的回應不應該有 score（${String(result.score)}）`;
  }
  const codes = result['error-codes'] ?? [];
  if (codes.length > 0) {
    return `success 卻帶 error-codes：${codes.join(', ')}`;
  }
  if (/quota/i.test(JSON.stringify(result))) {
    return '回應提到 quota';
  }
  return null;
}

/** 取得 RECAPTCHA_SECRET_KEY，沒設定（或是空字串）就丟錯，讓 api 啟動失敗 */
export function getRecaptchaSecret(config: ConfigService): string {
  const secret = config.get<string>('RECAPTCHA_SECRET_KEY');
  if (!secret) {
    throw new Error('RECAPTCHA_SECRET_KEY 沒有設定，api 無法啟動');
  }
  return secret;
}

@Injectable()
export class RecaptchaService {
  private readonly logger = new Logger(RecaptchaService.name);
  private readonly secret: string;

  constructor(config: ConfigService) {
    this.secret = getRecaptchaSecret(config);
  }

  /** 驗證通過就結束；不通過丟 400，無法驗證丟 503 */
  async verify(token: string): Promise<void> {
    let result: SiteverifyResponse;
    try {
      const response = await fetch(SITEVERIFY_URL, {
        method: 'POST',
        body: new URLSearchParams({ secret: this.secret, response: token }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      result = (await response.json()) as SiteverifyResponse;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(`無法向 Google 驗證 reCAPTCHA：${reason}`);
      throw new ServiceUnavailableException(
        '暫時無法驗證 reCAPTCHA，請稍後再試',
      );
    }

    if (result.success === true) {
      const reason = quotaFailOpenReason(result);
      if (reason === null) {
        return;
      }
      // Google 的回應裡沒有 token 和 secret，可以整份記下來，誤判時才查得到原因
      this.logger.error(
        `reCAPTCHA 回應異常，可能是免費額度用完，不放行（${reason}）：${JSON.stringify(result).slice(0, 500)}`,
      );
      throw new ServiceUnavailableException(
        '暫時無法驗證 reCAPTCHA，請稍後再試',
      );
    }

    const codes = result['error-codes'] ?? [];
    if (codes.some((code) => CONFIG_ERROR_CODES.includes(code))) {
      this.logger.error(`RECAPTCHA_SECRET_KEY 設定有誤：${codes.join(', ')}`);
      throw new ServiceUnavailableException(
        '暫時無法驗證 reCAPTCHA，請稍後再試',
      );
    }
    this.logger.warn(
      `reCAPTCHA 驗證失敗：${codes.join(', ') || '（沒有錯誤代碼）'}`,
    );
    throw new BadRequestException('reCAPTCHA 驗證失敗，請重新驗證');
  }
}
