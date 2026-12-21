import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CONTACT_MAX_LENGTH } from './create-contact.dto';
import { SubmitContactDto } from './submit-contact.dto';

describe('SubmitContactDto', () => {
  // 和 main.ts 的全域設定相同
  const pipe = new ValidationPipe({ whitelist: true });
  const validate = (body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype: SubmitContactDto });

  const valid = {
    name: '王小明',
    email: 'test@example.com',
    phone: '0912345678',
    message: '想詢問服務內容',
    recaptchaToken: 'token-123',
  };

  it('合法資料通過，多送的欄位會被丟掉', async () => {
    await expect(validate({ ...valid, id: 'x' })).resolves.toEqual(valid);
  });

  it.each([
    ['沒帶 token', undefined],
    ['token 是空字串', ''],
  ])('%s：回 400（舊版前台送出的表單會被拒）', async (_case, token) => {
    await expect(validate({ ...valid, recaptchaToken: token })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('繼承 CreateContactDto 的檢查（例如訊息長度）', async () => {
    await expect(
      validate({
        ...valid,
        message: 'x'.repeat(CONTACT_MAX_LENGTH.message + 1),
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
