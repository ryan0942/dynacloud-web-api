import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/*
 * 通知前台清除公開內容的快取（todo.md #15）
 *
 * 前台把 API 的回應快取 60 秒；後台儲存後呼叫前台的 /api/revalidate，改的內容才會馬上出現。
 * - FRONT_REVALIDATE_URL、REVALIDATE_SECRET 任一個沒設定就不通知，前台最慢等快取過期才更新
 * - 通知失敗只記 log，不影響後台的儲存結果
 */

const TIMEOUT_MS = 3000;

@Injectable()
export class FrontCacheService {
  private readonly logger = new Logger(FrontCacheService.name);
  private readonly url?: string;
  private readonly secret?: string;

  constructor(config: ConfigService) {
    this.url = config.get<string>('FRONT_REVALIDATE_URL');
    this.secret = config.get<string>('REVALIDATE_SECRET');
    if (!this.url || !this.secret) {
      this.logger.warn(
        'FRONT_REVALIDATE_URL 或 REVALIDATE_SECRET 沒有設定，後台儲存後不會立即清除前台快取',
      );
    }
  }

  /** 不會丟錯，呼叫端不用等它完成 */
  async clear(): Promise<void> {
    if (!this.url || !this.secret) return;
    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { 'x-revalidate-secret': this.secret },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`清除前台快取失敗：${reason}`);
    }
  }
}
