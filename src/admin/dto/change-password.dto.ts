import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @ApiProperty({
    description: '舊密碼',
    example: 'admin123456',
  })
  @IsString()
  oldPassword: string;

  @ApiProperty({
    description: '新密碼',
    example: 'newPassword123',
    minLength: 12,
  })
  @IsString()
  @MinLength(12, { message: '新密碼至少需要 12 個字元' })
  newPassword: string;

  @ApiProperty({
    description: '確認新密碼（必須和新密碼相同，長度由 newPassword 檢查）',
    example: 'newPassword123',
  })
  @IsString()
  confirmPassword: string;
}

export class ChangePasswordResponseDto {
  @ApiProperty({
    description: '是否成功',
    example: true,
  })
  success: boolean;

  @ApiProperty({
    description: '回傳資料',
    example: null,
    nullable: true,
  })
  result: any;

  @ApiProperty({
    description: '回傳訊息',
    example: '更新管理員密碼成功',
  })
  message: string;
}
