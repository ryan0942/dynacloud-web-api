import {
  Controller,
  Get,
  INestApplication,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { AuthGuard } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { createHmac } from 'node:crypto';
import * as request from 'supertest';
import { PrismaService } from '../prisma.service';
import { AuthModule } from './auth.module';

const SECRET = 'test-secret-for-jwt-strategy-spec';
const ADMIN = { id: 'admin-id', name: '管理員' };

const b64 = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

/** 自己組 HS256 token：JwtService 會檢查 payload，簽不出 sub 格式錯誤的 token */
function signRaw(payload: object): string {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}`;
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
}

@Controller('protected')
class ProtectedController {
  @UseGuards(AuthGuard('jwt'))
  @Get()
  get(@Req() req: { user: unknown }) {
    return req.user;
  }
}

describe('JwtStrategy', () => {
  const original = process.env.JWT_SECRET;
  const findUnique = jest.fn();
  const jwt = new JwtService();
  let app: INestApplication;

  const sign = (payload: object, options: JwtSignOptions = {}) =>
    jwt.sign(payload, { secret: SECRET, expiresIn: '1d', ...options });
  const call = (token?: string) => {
    const req = request(app.getHttpServer()).get('/protected');
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true }),
        ThrottlerModule.forRoot([]),
        AuthModule,
      ],
      controllers: [ProtectedController],
    })
      .overrideProvider(PrismaService)
      .useValue({ admin: { findUnique } })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  beforeEach(() => {
    findUnique.mockReset();
    findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve(where.id === ADMIN.id ? ADMIN : null),
    );
  });

  afterAll(async () => {
    await app.close();
    if (original === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = original;
  });

  it('帳號存在：通過，req.user 是 DB 的資料', async () => {
    const res = await call(sign({ sub: ADMIN.id, name: '偽造的名稱' }));
    expect(res.status).toBe(200);
    expect(res.body).toEqual(ADMIN);
  });

  it('AuthModule 簽發的 token（登入用）是 HS256，可以通過', async () => {
    const token = app.get(JwtService, { strict: false }).sign({
      sub: ADMIN.id,
    });
    expect(jwt.decode(token, { complete: true }).header.alg).toBe('HS256');
    expect((await call(token)).status).toBe(200);
  });

  it('帳號已刪除：token 還沒過期也回 401', async () => {
    expect((await call(sign({ sub: 'deleted-id' }))).status).toBe(401);
  });

  it.each([{}, { sub: '' }, { sub: { not: '' } }])(
    'sub 不是有效字串（%j）：401，不查 DB',
    async (payload) => {
      expect((await call(signRaw(payload))).status).toBe(401);
      expect(findUnique).not.toHaveBeenCalled();
    },
  );

  it.each(['HS384', 'HS512'] as const)(
    '密鑰正確但演算法是 %s：401',
    async (algorithm) => {
      const token = sign({ sub: ADMIN.id }, { algorithm });
      expect((await call(token)).status).toBe(401);
    },
  );

  it('alg 是 none：401', async () => {
    const token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: ADMIN.id })}.`;
    expect((await call(token)).status).toBe(401);
  });

  it('過期、密鑰錯誤、沒帶 token：401', async () => {
    const expired = sign({ sub: ADMIN.id }, { expiresIn: -1 });
    const wrong = sign({ sub: ADMIN.id }, { secret: 'wrong' });
    for (const token of [expired, wrong, undefined]) {
      expect((await call(token)).status).toBe(401);
    }
  });

  it('DB 出錯：500，不是 401（後台收到 401 會把人登出）', async () => {
    findUnique.mockRejectedValue(new Error('db down'));
    expect((await call(sign({ sub: ADMIN.id }))).status).toBe(500);
  });
});
