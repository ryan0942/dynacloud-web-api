import { BadRequestException } from '@nestjs/common';
import { RecaptchaService } from '../recaptcha/recaptcha.service';
import { ContactController } from './contact.controller';
import { ContactService } from './contact.service';

describe('ContactController.create（POST /contact）', () => {
  const contact = {
    name: '王小明',
    email: 'test@example.com',
    phone: '0912345678',
    message: '想詢問服務內容',
  };
  const body = { ...contact, recaptchaToken: 'token-123' };

  let contactService: { create: jest.Mock };
  let recaptchaService: { verify: jest.Mock };
  let controller: ContactController;

  beforeEach(() => {
    contactService = { create: jest.fn().mockResolvedValue({ id: 'c1' }) };
    recaptchaService = { verify: jest.fn().mockResolvedValue(undefined) };
    controller = new ContactController(
      contactService as unknown as ContactService,
      recaptchaService as unknown as RecaptchaService,
    );
  });

  it('先驗證 token 再寫入；token 不會傳給 ContactService（不會寫進 DB）', async () => {
    await expect(controller.create(body)).resolves.toEqual({ id: 'c1' });

    expect(recaptchaService.verify).toHaveBeenCalledWith('token-123');
    expect(contactService.create).toHaveBeenCalledWith(contact);
    expect(recaptchaService.verify.mock.invocationCallOrder[0]).toBeLessThan(
      contactService.create.mock.invocationCallOrder[0],
    );
  });

  it('驗證失敗就不寫入（也就不會寄通知信）', async () => {
    recaptchaService.verify.mockRejectedValue(
      new BadRequestException('reCAPTCHA 驗證失敗，請重新驗證'),
    );

    await expect(controller.create(body)).rejects.toThrow(BadRequestException);
    expect(contactService.create).not.toHaveBeenCalled();
  });
});
