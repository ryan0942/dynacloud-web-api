import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CONTACT_MAX_LENGTH, CreateContactDto } from './create-contact.dto';

describe('CreateContactDto', () => {
  // 和 main.ts 的全域設定相同
  const pipe = new ValidationPipe({ whitelist: true });
  const validate = (body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype: CreateContactDto });

  /** 驗證失敗時的錯誤訊息；驗證通過就讓測試失敗 */
  const rejectionMessages = async (body: Record<string, unknown>) => {
    try {
      await validate(body);
    } catch (e) {
      expect(e).toBeInstanceOf(BadRequestException);
      return ((e as BadRequestException).getResponse() as { message: string[] })
        .message;
    }
    throw new Error('預期驗證失敗，但通過了');
  };

  const valid = {
    name: '王小明',
    email: 'test@example.com',
    phone: '0912345678',
    message: '想詢問服務內容',
  };

  /** 長度剛好 n 的合法 email（local part 最多 64 字元、網域每段最多 63 字元） */
  const emailOfLength = (n: number) => {
    const local = 'a'.repeat(60);
    const domain = `${'b'.repeat(63)}.${'c'.repeat(n - local.length - 1 - 68)}.com`;
    const email = `${local}@${domain}`;
    expect(email).toHaveLength(n);
    return email;
  };

  it('合法資料通過', async () => {
    await expect(validate(valid)).resolves.toEqual(valid);
  });

  it.each(['name', 'phone'] as const)(
    '%s：剛好上限通過，超過回 400',
    async (field) => {
      const max = CONTACT_MAX_LENGTH[field];
      await expect(
        validate({ ...valid, [field]: 'x'.repeat(max) }),
      ).resolves.toBeDefined();
      expect(
        await rejectionMessages({ ...valid, [field]: 'x'.repeat(max + 1) }),
      ).toEqual([
        `${field} must be shorter than or equal to ${max} characters`,
      ]);
    },
  );

  it('email：剛好上限通過，超過回 400', async () => {
    const max = CONTACT_MAX_LENGTH.email;
    await expect(
      validate({ ...valid, email: emailOfLength(max) }),
    ).resolves.toBeDefined();
    expect(
      await rejectionMessages({ ...valid, email: emailOfLength(max + 1) }),
    ).toEqual([`email must be shorter than or equal to ${max} characters`]);
  });

  it('message：中文剛好上限通過，超過回 400', async () => {
    const max = CONTACT_MAX_LENGTH.message;
    await expect(
      validate({ ...valid, message: '字'.repeat(max) }),
    ).resolves.toBeDefined();
    expect(
      await rejectionMessages({ ...valid, message: '字'.repeat(max + 1) }),
    ).toEqual([`message must be shorter than or equal to ${max} characters`]);
  });

  // 長度要和 DB（utf8mb4 VARCHAR）一樣以 code point 計算，見 common/validators/max-code-points.ts
  it('message：emoji（surrogate pair）一個算 1 字，剛好上限通過', async () => {
    const max = CONTACT_MAX_LENGTH.message;
    await expect(
      validate({ ...valid, message: '😀'.repeat(max) }),
    ).resolves.toBeDefined();
    expect(
      await rejectionMessages({ ...valid, message: '😀'.repeat(max + 1) }),
    ).toEqual([`message must be shorter than or equal to ${max} characters`]);
  });

  it('message：「❤️」是 2 個 code point（DB 也算 2 字），上限一半通過，超過回 400', async () => {
    const max = CONTACT_MAX_LENGTH.message;
    await expect(
      validate({ ...valid, message: '❤️'.repeat(max / 2) }),
    ).resolves.toBeDefined();
    // @MaxLength 會把這個算成 max 字而放行，寫進 DB 時是 2 × max 字，回 500
    expect(
      await rejectionMessages({ ...valid, message: '❤️'.repeat(max) }),
    ).toEqual([`message must be shorter than or equal to ${max} characters`]);
  });
});
