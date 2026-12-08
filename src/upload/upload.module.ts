import { Module } from '@nestjs/common';
import { UploadController } from './upload.controller';
import { GcsModule } from '../../gcs/gcs.module';
import { MulterModule } from '@nestjs/platform-express';
import { PassportModule } from '@nestjs/passport';
import { FileUploadService } from './upload.service';

@Module({
  imports: [
    // 記憶體儲存、大小與類型限制都在 FileUploadService
    MulterModule.registerAsync({ useClass: FileUploadService }),
    GcsModule,
    PassportModule,
  ],
  controllers: [UploadController],
})
export class UploadModule {}
