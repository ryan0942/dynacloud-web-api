import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateBannerDto } from '../../banner/dto/create-banner.dto';
import { UpdateBannerDto } from '../../banner/dto/update-banner.dto';
import { CreateCustomerDto } from '../../customer/dto/create-customer.dto';
import { UpdateCustomerDto } from '../../customer/dto/update-customer.dto';

const FIELDS: [string, new () => object, string][] = [
  ['CreateCustomerDto', CreateCustomerDto, 'url'],
  ['UpdateCustomerDto', UpdateCustomerDto, 'url'],
  ['CreateBannerDto', CreateBannerDto, 'zh_link'],
  ['CreateBannerDto', CreateBannerDto, 'en_link'],
  ['UpdateBannerDto', UpdateBannerDto, 'zh_link'],
  ['UpdateBannerDto', UpdateBannerDto, 'en_link'],
];

describe.each(FIELDS)('IsHttpUrl：%s（%p）的 %s', (_name, Dto, field) => {
  const isValid = async (value: unknown) => {
    const errors = await validate(plainToInstance(Dto, { [field]: value }));
    return !errors.some((error) => error.property === field);
  };

  it.each([
    'https://www.dynacloud.ai/tw/news/56250aef-b160-4eb2-8b91-fa587bcc7bac',
    'https://forms.gle/ywB53YNq5JDLXDE76',
    'http://example.com/?a=1&b=2#c',
    null,
    undefined,
  ])('接受 %p', async (value) => {
    expect(await isValid(value)).toBe(true);
  });

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'java\nscript:alert(1)',
    'javascript://example.com/%0aalert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'ftp://example.com',
    'example.com',
    '//example.com',
    123,
  ])('拒絕 %p', async (value) => {
    expect(await isValid(value)).toBe(false);
  });
});
