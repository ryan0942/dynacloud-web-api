import { BadRequestException } from '@nestjs/common';
import * as path from 'node:path';

/**
 * 上傳檔案的白名單與檢查（todo.md #5）
 *
 * 後台的上傳欄位：圖片是 jpg／jpeg／png／webp／svg（Banner 是 image/*、video/*），
 * 後台自己限制圖片 5MB、影片 20MB。這裡檢查三件事：
 * 1. 副檔名在白名單裡：multer 的 fileFilter，檔案讀進記憶體之前就擋掉
 * 2. 用檔頭判斷實際格式，必須是白名單裡的格式；不能只看副檔名和瀏覽器送來的 mimetype
 * 3. 存到 GCS 的副檔名和 Content-Type 依實際格式決定，不採用瀏覽器送來的 mimetype
 *    （否則把網頁取名成 a.png、mimetype 填 text/html，存上去之後打開網址就會被當成網頁）
 *
 * 副檔名和實際格式不同、但兩者都是允許的格式時（例如 GIF 取名成 .jpg），照實際格式存。
 * 2026-12-07 檢查 production bucket：322 個檔案裡有 9 個是這種情況（GIF、WebP、PNG 取名成 .jpg，
 * JPEG 取名成 .png），都是正常的圖片，所以不能因為副檔名不符就拒絕。
 */

/** 單一檔案上限：和後台影片的上限（20MB）一致；後台 server action 的 body 上限是 21MB */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

type Category = 'image' | 'video';

type BinaryType = {
  /** 存檔用的副檔名 */
  ext: string;
  contentType: string;
  category: Category;
  /** 檔頭是不是這種格式 */
  matches: (buffer: Buffer) => boolean;
};

const hasBytes = (buffer: Buffer, bytes: number[], offset = 0) =>
  buffer.length >= offset + bytes.length &&
  bytes.every((byte, i) => buffer[offset + i] === byte);

const hasAscii = (buffer: Buffer, text: string, offset = 0) =>
  buffer.length >= offset + text.length &&
  buffer.toString('latin1', offset, offset + text.length) === text;

const JPEG: BinaryType = {
  ext: '.jpg',
  contentType: 'image/jpeg',
  category: 'image',
  matches: (b) => hasBytes(b, [0xff, 0xd8, 0xff]),
};
const PNG: BinaryType = {
  ext: '.png',
  contentType: 'image/png',
  category: 'image',
  matches: (b) => hasBytes(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
};
const WEBP: BinaryType = {
  ext: '.webp',
  contentType: 'image/webp',
  category: 'image',
  matches: (b) => hasAscii(b, 'RIFF') && hasAscii(b, 'WEBP', 8),
};
const GIF: BinaryType = {
  ext: '.gif',
  contentType: 'image/gif',
  category: 'image',
  matches: (b) => hasAscii(b, 'GIF87a') || hasAscii(b, 'GIF89a'),
};
const MP4: BinaryType = {
  ext: '.mp4',
  contentType: 'video/mp4',
  category: 'video',
  matches: (b) => hasAscii(b, 'ftyp', 4),
};
const WEBM: BinaryType = {
  ext: '.webm',
  contentType: 'video/webm',
  category: 'video',
  matches: (b) => hasBytes(b, [0x1a, 0x45, 0xdf, 0xa3]),
};

const BINARY_TYPES = [JPEG, PNG, WEBP, GIF, MP4, WEBM];

/** 白名單：副檔名（小寫）→ 格式。SVG 是文字檔，另外檢查 */
const EXTENSIONS: Record<string, BinaryType | 'svg'> = {
  '.jpg': JPEG,
  '.jpeg': JPEG,
  '.png': PNG,
  '.webp': WEBP,
  '.gif': GIF,
  '.svg': 'svg',
  '.mp4': MP4,
  '.webm': WEBM,
};

const ALLOWED_EXTENSIONS = Object.keys(EXTENSIONS)
  .map((ext) => ext.slice(1))
  .join('、');

/** SVG 裡不能出現的元素（可以執行程式或內嵌網頁），允許帶 namespace 前綴，例如 <h:script> */
const SVG_FORBIDDEN_ELEMENTS = [
  'script',
  'foreignObject',
  'iframe',
  'embed',
  'object',
  'handler',
].map((name) => new RegExp(`<\\s*([\\w.-]+:)?${name}[\\s/>]`, 'i'));

/** 把 &#106; &#x6a; 這類字元參照換回原本的字元，避免用編碼繞過檢查（例如 java&#x73;cript:） */
function decodeCharRefs(text: string): string {
  const fromCodePoint = (n: number) =>
    n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  return text
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) =>
      fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);?/g, (_, dec: string) =>
      fromCodePoint(parseInt(dec, 10)),
    );
}

/**
 * SVG 是文字檔，可以夾帶 script。主要的防護是存到 GCS 時設 Content-Disposition: attachment：
 * 網頁用 <img> 顯示時本來就不會執行 script，直接打開網址則會變成下載，不會在瀏覽器裡執行。
 * 這裡再擋掉明顯可以執行程式的寫法，當作第二道防線（黑名單，不保證擋得完）。
 */
function checkSvg(buffer: Buffer): string | null {
  const text = decodeCharRefs(buffer.toString('utf8'));
  if (!/<\s*([\w.-]+:)?svg[\s/>]/i.test(text)) {
    return '檔案內容不是 SVG，和副檔名不符';
  }
  // 瀏覽器解析網址時會忽略 tab、換行，java\tscript: 也有效，所以檢查前先拿掉空白和控制字元
  // eslint-disable-next-line no-control-regex -- 刻意比對控制字元
  const compact = text.replace(/[\s\u0000-\u001f]+/g, '');
  const unsafe =
    SVG_FORBIDDEN_ELEMENTS.some((pattern) => pattern.test(text)) ||
    /<!ENTITY/i.test(text) || // 自訂 entity 可以在解析時才展開成 <script>
    /<\?xml-stylesheet/i.test(text) || // XSLT 可以產生含 script 的網頁
    /\bon[a-z]+\s*=/i.test(text) || // onload= 等事件屬性
    /(javascript|vbscript):/i.test(compact) ||
    /data:text\/html/i.test(compact);
  return unsafe
    ? 'SVG 不能包含 script、事件屬性（onload 等）、javascript: 連結或內嵌網頁'
    : null;
}

const unsupportedTypeMessage = () =>
  `不支援這種檔案類型，只接受 ${ALLOWED_EXTENSIONS}`;

const extensionOf = (fileName: string) => path.extname(fileName).toLowerCase();

/** multer 的 fileFilter：副檔名不在白名單就在讀進記憶體之前擋掉 */
export function uploadFileFilter(
  _req: unknown,
  file: { originalname: string },
  callback: (error: Error | null, acceptFile: boolean) => void,
): void {
  if (EXTENSIONS[extensionOf(file.originalname)]) {
    callback(null, true);
  } else {
    callback(new BadRequestException(unsupportedTypeMessage()), false);
  }
}

export type CheckedUpload = {
  buffer: Buffer;
  /** 存檔用的小寫副檔名，依實際格式決定，例如 .png */
  ext: string;
  contentType: string;
  /** SVG 是 attachment：直接打開網址會變成下載 */
  contentDisposition?: string;
};

/** 檢查上傳的檔案，回傳要存到 GCS 的內容；不合格就丟 400 */
export function checkUploadedFile(
  file: Express.Multer.File | undefined,
): CheckedUpload {
  if (!file) {
    throw new BadRequestException(
      '沒有收到檔案（form-data 的欄位名稱要是 file）',
    );
  }
  const claimedExt = extensionOf(file.originalname);
  const claimed = EXTENSIONS[claimedExt];
  if (!claimed) {
    throw new BadRequestException(unsupportedTypeMessage());
  }

  if (claimed === 'svg') {
    const error = checkSvg(file.buffer);
    if (error) throw new BadRequestException(error);
    return {
      buffer: file.buffer,
      ext: '.svg',
      contentType: 'image/svg+xml',
      contentDisposition: 'attachment',
    };
  }

  const actual = BINARY_TYPES.find((type) => type.matches(file.buffer));
  if (!actual) {
    throw new BadRequestException(
      '檔案內容不是支援的格式（jpg、png、webp、gif、mp4、webm），和副檔名不符',
    );
  }
  if (actual.category !== claimed.category) {
    throw new BadRequestException(
      actual.category === 'video'
        ? '副檔名是圖片，檔案內容卻是影片，和副檔名不符'
        : '副檔名是影片，檔案內容卻是圖片，和副檔名不符',
    );
  }
  return {
    buffer: file.buffer,
    // 副檔名和內容一致就保留原本的寫法（.jpeg 還是 .jpeg），不一致就改成實際格式的副檔名
    ext: actual === claimed ? claimedExt : actual.ext,
    contentType: actual.contentType,
  };
}
