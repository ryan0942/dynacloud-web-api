import { Injectable } from '@nestjs/common';
import {
  MulterOptionsFactory,
  MulterModuleOptions,
} from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { MAX_UPLOAD_BYTES, uploadFileFilter } from './upload-file-types';

/** 上傳用的 multer 設定（upload.module.ts 用 MulterModule.registerAsync 套用） */
@Injectable()
export class FileUploadService implements MulterOptionsFactory {
  createMulterOptions(): MulterModuleOptions {
    return {
      storage: memoryStorage(), // 存在記憶體，檢查完直接上傳到 GCS；記憶體用量靠 limits.fileSize 限制
      limits: {
        fileSize: MAX_UPLOAD_BYTES, // 超過回 413
        files: 1,
        // 後台只送一個 file 欄位；限制欄位數量，避免一個請求塞大量欄位（security-updates.md #3）
        fields: 5,
        parts: 6,
      },
      fileFilter: uploadFileFilter, // 副檔名不在白名單回 400
    };
  }
}
