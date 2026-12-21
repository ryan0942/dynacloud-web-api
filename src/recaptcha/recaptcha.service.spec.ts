import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RecaptchaService, SITEVERIFY_URL } from './recaptcha.service';

describe('RecaptchaService', () => {
  const configWith = (secret?: string) =>
    ({ get: () => secret }) as unknown as ConfigService;

  /** 假的 fetch 回應（只用到 ok、status、json） */
  const reply = (body: unknown, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;
  let service: RecaptchaService;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    service = new RecaptchaService(configWith('s3cret'));
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it.each([undefined, ''])(
    '沒設定 secret（%p）就丟錯，api 啟動失敗',
    (secret) => {
      expect(() => new RecaptchaService(configWith(secret))).toThrow(
        'RECAPTCHA_SECRET_KEY 沒有設定',
      );
    },
  );

  it('Google 回 success 就通過；送出 secret 和 token，並設定逾時', async () => {
    fetchMock.mockResolvedValue(
      reply({ success: true, hostname: 'dynacloud.ai' }),
    );

    await expect(service.verify('tok')).resolves.toBeUndefined();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(SITEVERIFY_URL);
    expect(init.method).toBe('POST');
    const body = init.body as URLSearchParams;
    expect(body.get('secret')).toBe('s3cret');
    expect(body.get('response')).toBe('tok');
    expect(init.signal).toBeTruthy();
  });

  it('正常的 v2 回應（2026-12-16 Google 測試 key 實際回的格式）通過', async () => {
    fetchMock.mockResolvedValue(
      reply({
        success: true,
        challenge_ts: '2026-12-16T01:57:13Z',
        hostname: 'testkey.google.com',
      }),
    );
    await expect(service.verify('tok')).resolves.toBeUndefined();
  });

  // 免費額度用完時 Google 回 success:true + 固定 score 0.9 + 「Over free quota.」，文件沒寫訊息在哪個欄位
  it.each([
    [
      '文件描述的格式（score 0.9 + 訊息）',
      { success: true, score: 0.9, 'error-codes': ['Over free quota.'] },
    ],
    ['只有 score', { success: true, score: 0.9, hostname: 'dynacloud.ai' }],
    [
      '只有 error-codes',
      { success: true, 'error-codes': ['Over free quota.'] },
    ],
    [
      '訊息在其他欄位',
      { success: true, hostname: 'dynacloud.ai', message: 'Over free quota.' },
    ],
    [
      '訊息在巢狀欄位、大寫',
      { success: true, error: { reason: 'QUOTA_EXCEEDED' } },
    ],
  ])('額度用完的放行（%s）：回 503，不放行', async (_case, body) => {
    fetchMock.mockResolvedValue(reply(body));
    await expect(service.verify('tok')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it.each(['invalid-input-response', 'timeout-or-duplicate'])(
    'token 不對（%s）回 400',
    async (code) => {
      fetchMock.mockResolvedValue(
        reply({ success: false, 'error-codes': [code] }),
      );
      await expect(service.verify('tok')).rejects.toThrow(BadRequestException);
    },
  );

  it('沒有錯誤代碼的失敗也回 400', async () => {
    fetchMock.mockResolvedValue(reply({ success: false }));
    await expect(service.verify('tok')).rejects.toThrow(BadRequestException);
  });

  it.each(['invalid-input-secret', 'missing-input-secret'])(
    'secret 設定有誤（%s）回 503，不怪到訪客頭上',
    async (code) => {
      fetchMock.mockResolvedValue(
        reply({ success: false, 'error-codes': [code] }),
      );
      await expect(service.verify('tok')).rejects.toThrow(
        ServiceUnavailableException,
      );
    },
  );

  it.each([
    ['連不到 Google', () => Promise.reject(new TypeError('fetch failed'))],
    [
      '逾時',
      () =>
        Promise.reject(
          Object.assign(new Error('The operation was aborted due to timeout'), {
            name: 'TimeoutError',
          }),
        ),
    ],
    ['Google 回 HTTP 500', () => Promise.resolve(reply({}, 500))],
    [
      '回應不是 JSON',
      () =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.reject(new SyntaxError('Unexpected token <')),
        }),
    ],
  ])('%s：回 503，不放行', async (_case, impl) => {
    fetchMock.mockImplementation(impl);
    await expect(service.verify('tok')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
