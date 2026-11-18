import { LoginAttemptsService } from './login-attempts.service';

const MIN = 60_000;

describe('LoginAttemptsService', () => {
  let svc: LoginAttemptsService;
  const t0 = 1_700_000_000_000;

  beforeEach(() => {
    delete process.env.LOGIN_MAX_FAILURES;
    delete process.env.LOGIN_LOCK_MINUTES;
    svc = new LoginAttemptsService();
  });

  it('預設 5 次、15 分鐘', () => {
    expect(svc.maxFailures).toBe(5);
    expect(svc.lockMs).toBe(15 * MIN);
  });

  it('可以用環境變數調整，不合法的值用預設', () => {
    process.env.LOGIN_MAX_FAILURES = '3';
    process.env.LOGIN_LOCK_MINUTES = 'abc';
    const s = new LoginAttemptsService();
    expect(s.maxFailures).toBe(3);
    expect(s.lockMs).toBe(15 * MIN);
  });

  it('連續失敗 5 次才鎖定，鎖定 15 分鐘後解除', () => {
    for (let i = 1; i <= 4; i++) {
      expect(svc.recordFailure('admin', t0 + i)).toEqual({
        failures: i,
        locked: false,
      });
      expect(svc.lockedFor('admin', t0 + i)).toBe(0);
    }
    expect(svc.recordFailure('admin', t0 + 5)).toEqual({
      failures: 5,
      locked: true,
    });
    expect(svc.lockedFor('admin', t0 + 5)).toBe(15 * MIN);
    expect(svc.lockedFor('admin', t0 + 5 + 15 * MIN - 1)).toBe(1);
    expect(svc.lockedFor('admin', t0 + 5 + 15 * MIN)).toBe(0);
    // 解除後重新計算
    expect(svc.recordFailure('admin', t0 + 16 * MIN)).toEqual({
      failures: 1,
      locked: false,
    });
  });

  it('鎖定期間再失敗不會延長鎖定', () => {
    for (let i = 0; i < 5; i++) svc.recordFailure('admin', t0);
    svc.recordFailure('admin', t0 + 10 * MIN);
    expect(svc.lockedFor('admin', t0 + 15 * MIN)).toBe(0);
  });

  it('登入成功會歸零', () => {
    for (let i = 0; i < 4; i++) svc.recordFailure('admin', t0);
    svc.recordSuccess('admin');
    expect(svc.recordFailure('admin', t0)).toEqual({
      failures: 1,
      locked: false,
    });
  });

  it('距離第一次失敗超過 15 分鐘，次數重新計算', () => {
    for (let i = 0; i < 4; i++) svc.recordFailure('admin', t0);
    expect(svc.recordFailure('admin', t0 + 15 * MIN + 1)).toEqual({
      failures: 1,
      locked: false,
    });
  });

  it('帳號不分大小寫、忽略前後空白', () => {
    for (let i = 0; i < 5; i++) svc.recordFailure('Admin ', t0);
    expect(svc.lockedFor('admin', t0)).toBeGreaterThan(0);
  });

  it('不同帳號分開計算', () => {
    for (let i = 0; i < 5; i++) svc.recordFailure('a', t0);
    expect(svc.lockedFor('b', t0)).toBe(0);
  });

  it('記住的帳號數有上限，先丟掉最久沒更新的', () => {
    for (let i = 0; i < 10_001; i++) svc.recordFailure(`user${i}`, t0);
    // user0 被擠掉，次數從 1 重新開始；最後一個還在
    expect(svc.recordFailure('user0', t0)).toEqual({
      failures: 1,
      locked: false,
    });
    expect(svc.recordFailure('user10000', t0)).toEqual({
      failures: 2,
      locked: false,
    });
  });
});
