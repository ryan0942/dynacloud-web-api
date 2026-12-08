import { INestApplication } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { GcsStorageService } from '../../gcs/gcs-storage.service';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import { MAX_UPLOAD_BYTES } from './upload-file-types';
import { UploadModule } from './upload.module';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32),
]);
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(32),
]);
const MP4 = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftypisom'),
  Buffer.alloc(32),
]);

const svg = (
  inner: string,
  prolog = '<?xml version="1.0" encoding="UTF-8"?>',
) =>
  Buffer.from(
    `${prolog}<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`,
  );

/** Illustrator 之類的工具匯出的 SVG：有 DOCTYPE、enable-background、文字裡有 on，都不能被誤擋 */
const ILLUSTRATOR_SVG = Buffer.from(
  '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<!-- Generator: Adobe Illustrator 27.0.0, SVG Export Plug-In -->\n' +
    '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n' +
    '<svg version="1.1" id="Layer_1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"' +
    ' x="0px" y="0px" viewBox="0 0 10 10" enable-background="new 0 0 10 10" xml:space="preserve">\n' +
    '<style type="text/css">.st0{fill:#0A64C8;font-family:\'Arial\';}</style>\n' +
    '<polygon class="st0" points="0,0 10,0 5,10"/>\n' +
    '<text font-family="Arial">Button on top &#x2014; DynaCloud</text>\n' +
    '<a xlink:href="https://dynacloud.ai/"><circle cx="5" cy="5" r="1"/></a>\n' +
    '</svg>\n',
);

describe('UploadController（POST /files/upload）', () => {
  let app: INestApplication<App>;
  const gcs = { uploadFile: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [UploadModule],
    })
      .overrideProvider(GcsStorageService)
      .useValue(gcs)
      .overrideGuard(AuthGuard('jwt'))
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    gcs.uploadFile.mockReset();
    gcs.uploadFile.mockImplementation(
      async ({ fileName }: { fileName: string }) =>
        `https://storage.example/${fileName}`,
    );
  });

  const upload = (buffer: Buffer, filename: string, contentType?: string) =>
    request(app.getHttpServer())
      .post('/files/upload')
      .attach(
        'file',
        buffer,
        contentType ? { filename, contentType } : { filename },
      );

  const savedWith = () => gcs.uploadFile.mock.calls[0][0];

  describe('接受', () => {
    it('PNG：Content-Type 由伺服器決定，檔名是 uuid + 副檔名', async () => {
      const res = await upload(PNG, 'logo.png', 'image/png').expect(201);

      expect(savedWith()).toMatchObject({
        contentType: 'image/png',
        contentDisposition: undefined,
      });
      expect(savedWith().fileName).toMatch(/^uploads\/[0-9a-f-]{36}\.png$/);
      expect(res.body).toEqual({
        url: `https://storage.example/${savedWith().fileName}`,
      });
    });

    it('不採用瀏覽器送來的 mimetype（PNG 配 text/html 也存成 image/png）', async () => {
      await upload(PNG, 'logo.png', 'text/html').expect(201);
      expect(savedWith().contentType).toBe('image/png');
    });

    it('副檔名大小寫不分，存檔時改成小寫', async () => {
      await upload(JPEG, 'PHOTO.JPG').expect(201);
      expect(savedWith()).toMatchObject({ contentType: 'image/jpeg' });
      expect(savedWith().fileName).toMatch(/\.jpg$/);
    });

    it.each([
      [
        'GIF 取名成 .jpg',
        Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32)]),
        'a.jpg',
        '.gif',
        'image/gif',
      ],
      ['PNG 取名成 .jpg', PNG, 'a.jpg', '.png', 'image/png'],
      ['JPEG 取名成 .png', JPEG, 'a.png', '.jpg', 'image/jpeg'],
      [
        'WebP 取名成 .jpg',
        Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.alloc(32)]),
        'a.jpg',
        '.webp',
        'image/webp',
      ],
    ])(
      '副檔名和實際格式不同（bucket 裡實際有的情況）：%s → 照實際格式存',
      async (_label, buffer, filename, ext, contentType) => {
        await upload(buffer, filename).expect(201);
        expect(savedWith().contentType).toBe(contentType);
        expect(savedWith().fileName.endsWith(ext)).toBe(true);
      },
    );

    it('.jpeg 保留原本的副檔名', async () => {
      await upload(JPEG, 'photo.jpeg').expect(201);
      expect(savedWith().fileName).toMatch(/\.jpeg$/);
    });

    it('MP4', async () => {
      await upload(MP4, 'banner.mp4', 'video/mp4').expect(201);
      expect(savedWith().contentType).toBe('video/mp4');
    });

    it('一般的 SVG：存成 image/svg+xml + Content-Disposition: attachment', async () => {
      await upload(ILLUSTRATOR_SVG, 'logo.svg', 'image/svg+xml').expect(201);
      expect(savedWith()).toMatchObject({
        contentType: 'image/svg+xml',
        contentDisposition: 'attachment',
      });
    });

    it('檔案大小剛好 20MB', async () => {
      const big = Buffer.concat([
        PNG,
        Buffer.alloc(MAX_UPLOAD_BYTES - PNG.length),
      ]);
      await upload(big, 'big.png').expect(201);
    });
  });

  describe('拒絕', () => {
    it('沒有檔案 → 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/files/upload')
        .field('name', 'x')
        .expect(400);
      expect(res.body).toMatchObject({ success: false, result: null });
      expect(res.body.message).toContain('沒有收到檔案');
    });

    it.each([
      ['page.html', 'text/html'],
      ['image.svgz', 'image/svg+xml'],
      ['run.exe', 'application/octet-stream'],
      ['noext', 'image/png'],
      ['clip.mov', 'video/quicktime'],
    ])('副檔名不在白名單：%s → 400', async (filename, contentType) => {
      const res = await upload(PNG, filename, contentType).expect(400);
      expect(res.body.message).toContain('不支援這種檔案類型');
      expect(gcs.uploadFile).not.toHaveBeenCalled();
    });

    it.each([
      [
        'HTML 取名成 .png',
        Buffer.from('<html><script>alert(1)</script></html>'),
        'a.png',
      ],
      ['SVG 取名成 .png', svg('<circle r="1"/>'), 'a.png'],
      ['空檔案', Buffer.alloc(0), 'a.png'],
      ['文字檔取名成 .svg', Buffer.from('hello'), 'a.svg'],
      ['影片取名成 .jpg', MP4, 'a.jpg'],
      ['圖片取名成 .mp4', PNG, 'a.mp4'],
    ])('內容和副檔名不符：%s → 400', async (_label, buffer, filename) => {
      const res = await upload(buffer, filename).expect(400);
      expect(res.body.message).toMatch(/和副檔名不符/);
      expect(gcs.uploadFile).not.toHaveBeenCalled();
    });

    it.each([
      ['<script>', svg('<script>alert(1)</script>')],
      [
        '帶 namespace 前綴的 script',
        svg(
          '<h:script xmlns:h="http://www.w3.org/1999/xhtml">alert(1)</h:script>',
        ),
      ],
      [
        'onload 屬性',
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
        ),
      ],
      [
        '/onload 屬性',
        Buffer.from(
          '<svg/onload=alert(1) xmlns="http://www.w3.org/2000/svg"></svg>',
        ),
      ],
      [
        'javascript: 連結',
        svg('<a href="javascript:alert(1)"><circle r="1"/></a>'),
      ],
      [
        '字元參照編碼的 javascript:',
        svg('<a href="java&#x73;cript&#58;alert(1)"><circle r="1"/></a>'),
      ],
      [
        '夾 tab 的 javascript:',
        svg('<a href="java\tscript:alert(1)"><circle r="1"/></a>'),
      ],
      [
        'foreignObject',
        svg(
          '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>',
        ),
      ],
      ['iframe', svg('<iframe src="https://evil.example"/>')],
      [
        '自訂 ENTITY',
        svg(
          '<text>&x;</text>',
          '<!DOCTYPE svg [<!ENTITY x "&#60;script&#62;alert(1)&#60;/script&#62;">]>',
        ),
      ],
      [
        'xml-stylesheet',
        svg('', '<?xml-stylesheet type="text/xsl" href="data:text/xml,x"?>'),
      ],
      [
        'data:text/html',
        svg('<image href="data:text/html;base64,PHNjcmlwdD4="/>'),
      ],
    ])('SVG 含有可以執行的內容：%s → 400', async (_label, buffer) => {
      const res = await upload(buffer, 'logo.svg', 'image/svg+xml').expect(400);
      expect(res.body.message).toContain('SVG 不能包含');
      expect(gcs.uploadFile).not.toHaveBeenCalled();
    });

    it('超過 20MB → 413', async () => {
      const tooBig = Buffer.concat([
        PNG,
        Buffer.alloc(MAX_UPLOAD_BYTES - PNG.length + 1),
      ]);
      const res = await upload(tooBig, 'big.png').expect(413);
      expect(res.body).toMatchObject({ success: false, result: null });
      expect(gcs.uploadFile).not.toHaveBeenCalled();
    });

    it('一次送兩個檔案 → 400', async () => {
      await request(app.getHttpServer())
        .post('/files/upload')
        .attach('file', PNG, 'a.png')
        .attach('file', PNG, 'b.png')
        .expect(400);
      expect(gcs.uploadFile).not.toHaveBeenCalled();
    });

    it('檔案放在其他欄位名稱 → 400', async () => {
      await request(app.getHttpServer())
        .post('/files/upload')
        .attach('image', PNG, 'a.png')
        .expect(400);
      expect(gcs.uploadFile).not.toHaveBeenCalled();
    });

    it('欄位太多 → 400（不會讓 process 掛掉）', async () => {
      let req = request(app.getHttpServer()).post('/files/upload');
      for (let i = 0; i < 50; i++) req = req.field(`f${i}`, 'x');
      await req.attach('file', PNG, 'a.png').expect(400);
      expect(gcs.uploadFile).not.toHaveBeenCalled();
    });
  });
});
