import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { FrontCacheService } from './front-cache.service';

/**
 * 登入後的寫入成功時，清除前台快取。掛在全域，之後新增的寫入端點不用另外處理。
 * 用 req.user（AuthGuard('jwt') 通過才有）排除 POST /contact 和登入：不然任何人送表單就能一直清快取。
 */
@Injectable()
export class FrontCacheInterceptor implements NestInterceptor {
  constructor(private readonly frontCache: FrontCacheService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context
      .switchToHttp()
      .getRequest<{ method: string; user?: unknown }>();
    if (req.method === 'GET' || req.method === 'HEAD' || !req.user) {
      return next.handle();
    }
    return next.handle().pipe(tap(() => void this.frontCache.clear()));
  }
}
