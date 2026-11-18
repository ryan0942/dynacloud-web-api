import { Injectable } from '@nestjs/common';

/*
 * 登入失敗次數與帳號鎖定（防暴力破解）
 *
 * - 以「帳號」計數，不分大小寫。不存在的帳號也計數，避免從「有沒有被鎖」判斷帳號是否存在
 * - LOGIN_LOCK_MINUTES 內連續失敗 LOGIN_MAX_FAILURES 次 → 鎖定 LOGIN_LOCK_MINUTES 分鐘；登入成功就歸零
 * - 鎖定期間不檢查密碼，再嘗試也不會延長鎖定時間
 * - 只存在記憶體：目前只有一個 api 容器，重啟會歸零。之後如果有多個容器，要改存 DB 或 Redis
 *
 * 每個 IP 的次數限制另外由登入端點的 @Throttle 處理（見 auth.controller.ts）。
 */

interface AttemptEntry {
  failures: number;
  firstFailureAt: number;
  /** 0 = 沒有鎖定 */
  lockedUntil: number;
}

/** 最多記住幾個帳號，避免有人用大量隨機帳號塞爆記憶體 */
const MAX_ENTRIES = 10_000;

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

@Injectable()
export class LoginAttemptsService {
  readonly maxFailures = positiveInt(process.env.LOGIN_MAX_FAILURES, 5);
  readonly lockMs = positiveInt(process.env.LOGIN_LOCK_MINUTES, 15) * 60_000;

  private readonly entries = new Map<string, AttemptEntry>();

  private key(account: string): string {
    return account.trim().toLowerCase();
  }

  /** 鎖定中回傳剩下的毫秒數，沒有鎖定回傳 0 */
  lockedFor(account: string, now = Date.now()): number {
    const k = this.key(account);
    const entry = this.entries.get(k);
    if (!entry || entry.lockedUntil === 0) return 0;
    if (entry.lockedUntil > now) return entry.lockedUntil - now;
    this.entries.delete(k); // 鎖定到期，重新計算
    return 0;
  }

  /** 記錄一次失敗，回傳目前的連續失敗次數，以及是否因此被鎖定 */
  recordFailure(
    account: string,
    now = Date.now(),
  ): { failures: number; locked: boolean } {
    const k = this.key(account);
    let entry = this.entries.get(k);

    if (entry && entry.lockedUntil > now) {
      return { failures: entry.failures, locked: true };
    }
    if (
      !entry ||
      entry.lockedUntil !== 0 ||
      now - entry.firstFailureAt > this.lockMs
    ) {
      entry = { failures: 0, firstFailureAt: now, lockedUntil: 0 };
    }

    entry.failures += 1;
    if (entry.failures >= this.maxFailures) {
      entry.lockedUntil = now + this.lockMs;
    }

    // 刪掉再放回去，讓 Map 的順序維持「最久沒更新的在最前面」
    this.entries.delete(k);
    this.entries.set(k, entry);
    this.prune(now);

    return { failures: entry.failures, locked: entry.lockedUntil !== 0 };
  }

  recordSuccess(account: string): void {
    this.entries.delete(this.key(account));
  }

  private prune(now: number): void {
    if (this.entries.size <= MAX_ENTRIES) return;
    for (const [k, entry] of this.entries) {
      const expired = entry.lockedUntil
        ? entry.lockedUntil <= now
        : now - entry.firstFailureAt > this.lockMs;
      if (expired) this.entries.delete(k);
    }
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}
