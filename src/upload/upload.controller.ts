import {
  Controller,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { GcsStorageService } from '../../gcs/gcs-storage.service';
import { UploadResponseDto } from './dto/upload-response.dto';
import { checkUploadedFile } from './upload-file-types';

@ApiTags('檔案上傳')
@Controller('files')
export class UploadController {
  constructor(private readonly gcs: GcsStorageService) {}

  @Post('upload')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'UP-01 上傳檔案至 GCS',
    description:
      '接受 jpg、jpeg、png、webp、gif、svg、mp4、webm，單檔最大 20MB。檔案內容要和副檔名相符；SVG 不能含 script、事件屬性等內容，存上去之後直接打開網址會變成下載',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: '檔案上傳成功',
    type: UploadResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: '沒有檔案、類型不在白名單，或內容和副檔名不符',
  })
  @ApiResponse({ status: 401, description: '未授權' })
  @ApiResponse({ status: 413, description: '檔案超過 20MB' })
  @UseInterceptors(FileInterceptor('file')) // 前端 form-data 欄位名稱: file；限制見 upload.service.ts
  async uploadFile(@UploadedFile() file?: Express.Multer.File) {
    const upload = checkUploadedFile(file);
    const key = `uploads/${randomUUID()}${upload.ext}`;

    const url = await this.gcs.uploadFile({
      fileName: key,
      buffer: upload.buffer,
      contentType: upload.contentType,
      contentDisposition: upload.contentDisposition,
    });

    return {
      url,
    };
  }
}
