import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaService } from '../prisma.service';
import { AuthModule } from './auth.module';
import { getJwtSecret } from './jwt-secret';

describe('JWT_SECRET', () => {
  const original = process.env.JWT_SECRET;

  afterEach(() => {
    if (original === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = original;
  });

  describe('getJwtSecret', () => {
    const configWith = (value?: string) =>
      ({ get: () => value }) as unknown as ConfigService;

    it('有設定就回傳', () => {
      expect(getJwtSecret(configWith('s3cret'))).toBe('s3cret');
    });

    it.each([undefined, ''])('沒設定（%p）就丟錯，不再用預設值', (value) => {
      expect(() => getJwtSecret(configWith(value))).toThrow(
        'JWT_SECRET 沒有設定',
      );
    });
  });

  describe('AuthModule', () => {
    const compile = () =>
      Test.createTestingModule({
        // ThrottlerModule 在 AppModule 註冊，AuthController 的 ThrottlerGuard 需要它
        imports: [
          ConfigModule.forRoot({ ignoreEnvFile: true }),
          ThrottlerModule.forRoot([]),
          AuthModule,
        ],
      })
        // PrismaClient 建立時會把本機的 .env 載入 process.env（JWT_SECRET 會被放回去）；這裡不需要 DB，換成假的
        .overrideProvider(PrismaService)
        .useValue({})
        .compile();

    it('沒有 JWT_SECRET 時無法啟動', async () => {
      delete process.env.JWT_SECRET;
      await expect(compile()).rejects.toThrow('JWT_SECRET 沒有設定');
    });

    it('簽發用的是 JWT_SECRET', async () => {
      process.env.JWT_SECRET = 'test-secret-for-spec';
      const moduleRef = await compile();
      const jwt = moduleRef.get(JwtService);

      const token = await jwt.signAsync({ sub: 'admin-id' });
      await expect(
        jwt.verifyAsync(token, { secret: 'test-secret-for-spec' }),
      ).resolves.toMatchObject({
        sub: 'admin-id',
      });
      await expect(
        jwt.verifyAsync(token, { secret: 'your_jwt_secret' }),
      ).rejects.toThrow();
      await moduleRef.close();
    });
  });
});
