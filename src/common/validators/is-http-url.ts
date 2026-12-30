import { IsUrl } from 'class-validator';

/**
 * 會放進 <a href> 的網址：必須是 http:// 或 https:// 開頭的完整網址。
 *
 * - 擋掉 javascript:、data: 等可以執行程式的網址
 * - 不直接用 @IsUrl()：它的預設值接受 ftp://，也接受沒有協定的 example.com，
 *   放進 href 會變成站內的相對路徑，點了是 404
 */
export function IsHttpUrl(): PropertyDecorator {
  return IsUrl(
    { protocols: ['http', 'https'], require_protocol: true },
    { message: '$property 必須是 http:// 或 https:// 開頭的完整網址' },
  );
}
