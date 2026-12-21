import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';
import { CreateContactDto } from './create-contact.dto';

/**
 * POST /contact 的 body：聯絡資料 + 前台 reCAPTCHA 取得的 token。
 * token 只用來向 Google 驗證，不存進 DB（Contact 沒有這個欄位），controller 會先把它拿掉。
 */
export class SubmitContactDto extends CreateContactDto {
  @ApiProperty({
    description:
      'reCAPTCHA token（前台勾選後取得；只能驗證一次，約 2 分鐘後過期）',
    example: '03AFcWeA...',
  })
  @IsString()
  @IsNotEmpty()
  recaptchaToken: string;
}
