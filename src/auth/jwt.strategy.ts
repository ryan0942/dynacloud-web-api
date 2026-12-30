// src/auth/jwt.strategy.ts
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../prisma.service';
import { getJwtSecret, JWT_ALGORITHM } from './jwt-secret';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      // 從 HTTP 標頭中擷取 Bearer token
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: getJwtSecret(config),
      algorithms: [JWT_ALGORITHM],
    });
  }

  /**
   * 簽章和期限驗證通過後執行，回傳值會放到 req.user。
   * 每次都查 DB 確認帳號還在：token 有效 1 天，只看 token 的話，帳號刪除後還能繼續操作。
   */
  async validate(payload: { sub?: unknown }) {
    const id = payload.sub;
    if (typeof id !== 'string' || !id) throw new UnauthorizedException();

    const admin = await this.prisma.admin.findUnique({
      where: { id },
      select: { id: true, name: true },
    });
    if (!admin) throw new UnauthorizedException();
    return admin;
  }
}
