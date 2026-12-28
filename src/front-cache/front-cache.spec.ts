import {
  Controller,
  Delete,
  ExecutionContext,
  Get,
  INestApplication,
  InternalServerErrorException,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AddressInfo } from 'net';
import { FrontCacheModule } from './front-cache.module';
import { FrontCacheService } from './front-cache.service';

/** 代替 AuthGuard('jwt')：通過後設定 req.user */
class FakeJwtGuard {
  canActivate(context: ExecutionContext) {
    context.switchToHttp().getRequest<{ user?: unknown }>().user = { id: '1' };
    return true;
  }
}

@Controller()
class TestController {
  @Get('admin')
  @UseGuards(FakeJwtGuard)
  read() {
    return 'ok';
  }
  @Put('news')
  @UseGuards(FakeJwtGuard)
  update() {
    return 'ok';
  }
  @Delete('news')
  @UseGuards(FakeJwtGuard)
  fail() {
    throw new InternalServerErrorException();
  }
  @Post('contact')
  contact() {
    return 'ok';
  }
}

describe('FrontCacheInterceptor', () => {
  let app: INestApplication;
  let base: string;
  const clear = jest.fn().mockResolvedValue(undefined);

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [FrontCacheModule],
      controllers: [TestController],
    })
      .overrideProvider(FrontCacheService)
      .useValue({ clear })
      .compile();
    app = module.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    base = `http://127.0.0.1:${port}`;
  });
  afterAll(() => app.close());
  beforeEach(() => clear.mockClear());

  it.each([
    ['登入後寫入成功', 'PUT', '/news', 200, 1],
    ['登入後寫入失敗', 'DELETE', '/news', 500, 0],
    ['登入後讀取', 'GET', '/admin', 200, 0],
    ['訪客送表單', 'POST', '/contact', 201, 0],
  ])('%s', async (_name, method, path, status, calls) => {
    const res = await fetch(base + path, { method });
    expect(res.status).toBe(status);
    expect(clear).toHaveBeenCalledTimes(calls);
  });
});

describe('FrontCacheService', () => {
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;
  const create = (env: Record<string, string>) =>
    new FrontCacheService({
      get: (key: string) => env[key],
    } as unknown as ConfigService);
  const env = {
    FRONT_REVALIDATE_URL: 'http://front/api/revalidate',
    REVALIDATE_SECRET: 's3cret',
  };

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('帶密鑰呼叫前台', async () => {
    await create(env).clear();
    expect(fetchMock).toHaveBeenCalledWith(
      env.FRONT_REVALIDATE_URL,
      expect.objectContaining({
        method: 'POST',
        headers: { 'x-revalidate-secret': 's3cret' },
      }),
    );
  });

  it('沒設定就不呼叫', async () => {
    await create({ FRONT_REVALIDATE_URL: env.FRONT_REVALIDATE_URL }).clear();
    await create({ REVALIDATE_SECRET: 's3cret' }).clear();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('前台連不到或回錯誤時不丟錯', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(create(env).clear()).resolves.toBeUndefined();
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
    await expect(create(env).clear()).resolves.toBeUndefined();
  });
});
