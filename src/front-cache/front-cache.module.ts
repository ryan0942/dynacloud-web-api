import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { FrontCacheInterceptor } from './front-cache.interceptor';
import { FrontCacheService } from './front-cache.service';

@Module({
  imports: [ConfigModule],
  providers: [
    FrontCacheService,
    { provide: APP_INTERCEPTOR, useClass: FrontCacheInterceptor },
  ],
})
export class FrontCacheModule {}
