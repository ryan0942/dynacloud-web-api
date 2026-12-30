// src/auth/auth.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { getJwtSecret, JWT_ALGORITHM } from './jwt-secret';
import { PrismaService } from '../prisma.service';
import { LoginAttemptsService } from './login-attempts.service';

@Module({
  imports: [
    PassportModule,
    ConfigModule,
    // 用 registerAsync 從 ConfigService 讀 JWT_SECRET。原本的 register 在檔案載入時就讀 process.env，
    // 能讀到是因為 import @prisma/client 時順便載入了 .env，不能依賴這個副作用
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: getJwtSecret(config),
        signOptions: { expiresIn: '1d', algorithm: JWT_ALGORITHM },
      }),
    }),
  ],
  providers: [AuthService, JwtStrategy, PrismaService, LoginAttemptsService],
  controllers: [AuthController],
  exports: [AuthService, JwtModule], // 導出供其他模組使用
})
export class AuthModule {}
