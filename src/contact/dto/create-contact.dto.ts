import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString } from 'class-validator';
import { MaxCodePoints } from '../../common/validators/max-code-points';

/*
 * 長度上限對應 DB 欄位（Contact：name / email / phone 是 VARCHAR(191)，message 是 VARCHAR(1000)）。
 * 沒有這些限制時，超過長度的值會在寫入 DB 時出錯，API 回 500；現在改在驗證階段回 400。
 * 用 @MaxCodePoints 而不是 @MaxLength：算法要和 DB 相同，原因見 max-code-points.ts。
 * 前台的輸入上限在 dynacloud-front/src/types/api-request/contact.ts，要一起改。
 */
export const CONTACT_MAX_LENGTH = {
  name: 191,
  email: 191,
  phone: 191,
  message: 1000,
} as const;

export class CreateContactDto {
  @ApiProperty({
    description: '姓名',
    example: '王小明',
    maxLength: CONTACT_MAX_LENGTH.name,
  })
  @IsString()
  @IsNotEmpty()
  @MaxCodePoints(CONTACT_MAX_LENGTH.name)
  name: string;

  @ApiProperty({
    description: '電子郵件',
    example: 'example@email.com',
    maxLength: CONTACT_MAX_LENGTH.email,
  })
  @IsEmail()
  @IsNotEmpty()
  @MaxCodePoints(CONTACT_MAX_LENGTH.email)
  email: string;

  @ApiProperty({
    description: '電話號碼',
    example: '0912345678',
    maxLength: CONTACT_MAX_LENGTH.phone,
  })
  @IsString()
  @IsNotEmpty()
  @MaxCodePoints(CONTACT_MAX_LENGTH.phone)
  phone: string;

  @ApiProperty({
    description: '留言內容',
    example: '我想詢問關於貴公司的服務...',
    maxLength: CONTACT_MAX_LENGTH.message,
  })
  @IsString()
  @IsNotEmpty()
  @MaxCodePoints(CONTACT_MAX_LENGTH.message)
  message: string;
}
