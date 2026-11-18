import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma.service';
import * as bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { LoginAttemptsService } from './login-attempts.service';

import { pick } from 'ramda';

import { Admin } from '@/types/index';

type LoginResponse = Omit<Admin, 'password' | 'createdAt' | 'updatedAt'> & {
  avatar: string | null; // Allow avatar to be null
};

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');

  // 帳號不存在時也跑一次 bcrypt，回應時間才不會透露帳號是否存在（cost 和真實密碼一樣是 10）
  private readonly dummyHash = bcrypt.hashSync(randomUUID(), 10);

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private loginAttempts: LoginAttemptsService,
  ) {}

  // 驗證管理員帳號與密碼（同一帳號連續失敗會被暫時鎖定，見 LoginAttemptsService）
  async validateAdmin(
    account: unknown,
    password: unknown,
    ip?: string,
  ): Promise<LoginResponse | null> {
    if (
      typeof account !== 'string' ||
      typeof password !== 'string' ||
      !account ||
      !password
    ) {
      throw new UnauthorizedException('帳號或密碼欄位錯誤');
    }

    // 帳號是使用者輸入的，用 JSON.stringify 跳脫換行等字元，避免偽造 log
    const who = `account=${JSON.stringify(account.slice(0, 64))} ip=${ip ?? '-'}`;

    const lockedMs = this.loginAttempts.lockedFor(account);
    if (lockedMs > 0) {
      const minutes = Math.ceil(lockedMs / 60_000);
      this.logger.warn(`登入被拒：帳號鎖定中（剩 ${minutes} 分鐘）${who}`);
      throw new HttpException(
        `登入失敗次數過多，請 ${minutes} 分鐘後再試`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const admin = await this.prisma.admin.findUnique({ where: { account } });
    const isMatch = await bcrypt.compare(
      password,
      admin?.password || this.dummyHash,
    );

    if (!admin || !admin.password || !isMatch) {
      const { failures, locked } = this.loginAttempts.recordFailure(account);
      if (locked) {
        this.logger.warn(
          `帳號鎖定 ${this.loginAttempts.lockMs / 60_000} 分鐘：連續失敗 ${failures} 次 ${who}`,
        );
      } else {
        this.logger.warn(
          `登入失敗 ${failures}/${this.loginAttempts.maxFailures} ${who}`,
        );
      }
      throw new UnauthorizedException('帳號或密碼錯誤');
    }

    this.loginAttempts.recordSuccess(account);
    this.logger.log(`登入成功 ${who}`);

    const result = pick(['id', 'account', 'name', 'avatar'], admin);
    return {
      ...result,
      avatar: result.avatar || '', // 預設值
    };
  }

  // 登入成功後產生 JWT access token
  async login(admin: { account: string; id: string }) {
    try {
      const payload = { account: admin.account, sub: admin.id };
      // 設定 access token 的有效時間為一天
      const access_token = this.jwtService.sign(payload);

      return {
        access_token,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        throw new UnauthorizedException('登入失敗');
      }
      throw error;
    }
  }
}
