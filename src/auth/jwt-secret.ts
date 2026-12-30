import { ConfigService } from '@nestjs/config';

/** 簽發和驗證都固定用這個演算法，其他的一律拒絕 */
export const JWT_ALGORITHM = 'HS256';

/**
 * 取得 JWT_SECRET，沒設定（或是空字串）就直接丟錯，讓 api 啟動失敗。
 * 以前沒設定時會改用寫死的預設值，任何人都能偽造管理員 JWT（todo.md #1）。
 * 簽發（JwtModule）和驗證（JwtStrategy）都用這個函式，確保兩邊用同一個值。
 */
export function getJwtSecret(config: ConfigService): string {
  const secret = config.get<string>('JWT_SECRET');
  if (!secret) {
    throw new Error('JWT_SECRET 沒有設定，api 無法啟動');
  }
  return secret;
}
