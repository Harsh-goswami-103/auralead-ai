import { describe, expect, it } from 'vitest';
import { isDirectLocalhostRequest, isSameLocalhostOrigin, safeDashboardPath } from '@/lib/local-request';

const ORIGIN = 'http://localhost:3000';

describe('local-request guards', () => {
  it('allows direct localhost requests including Next.js synthesized loopback forwarded headers', () => {
    expect(isDirectLocalhostRequest(new Headers({ host: 'localhost:3000' }), ORIGIN)).toBe(true);
    expect(
      isDirectLocalhostRequest(
        new Headers({ host: 'localhost:3000', 'x-forwarded-host': 'localhost:3000', 'x-forwarded-for': '::1' }),
        ORIGIN,
      ),
    ).toBe(true);
    expect(
      isDirectLocalhostRequest(
        new Headers({ host: '127.0.0.1:3000', 'x-forwarded-host': '127.0.0.1:3000', 'x-forwarded-for': '::ffff:127.0.0.1' }),
        ORIGIN,
      ),
    ).toBe(true);
  });

  it('rejects external, LAN, tunnel, and proxied requests', () => {
    expect(isDirectLocalhostRequest(new Headers({ host: 'localhost:3000', 'x-forwarded-for': '203.0.113.10' }), ORIGIN)).toBe(false);
    expect(isDirectLocalhostRequest(new Headers({ host: 'localhost:3000', 'x-forwarded-for': '203.0.113.10, 127.0.0.1' }), ORIGIN)).toBe(false);
    expect(isDirectLocalhostRequest(new Headers({ host: 'localhost:3000', 'x-forwarded-host': 'demo.trycloudflare.com' }), ORIGIN)).toBe(false);
    expect(isDirectLocalhostRequest(new Headers({ host: '192.168.1.5:3000', 'x-forwarded-for': '192.168.1.50' }), ORIGIN)).toBe(false);
    expect(isDirectLocalhostRequest(new Headers({ host: 'localhost:3000', 'x-real-ip': '127.0.0.1' }), ORIGIN)).toBe(false);
    expect(isDirectLocalhostRequest(new Headers({ host: 'localhost:3000', 'cf-connecting-ip': '1.2.3.4' }), ORIGIN)).toBe(false);
    expect(isDirectLocalhostRequest(new Headers({ host: 'localhost:3000' }), 'https://app.example.com')).toBe(false);
  });

  it('checks same-origin localhost for mutating requests', () => {
    expect(isSameLocalhostOrigin(new Headers({ host: 'localhost:3000', origin: 'http://localhost:3000' }), ORIGIN)).toBe(true);
    expect(isSameLocalhostOrigin(new Headers({ host: 'localhost:3000', origin: 'https://evil.example' }), ORIGIN)).toBe(false);
    expect(isSameLocalhostOrigin(new Headers({ host: 'localhost:3000', origin: 'http://localhost:9999' }), ORIGIN)).toBe(false);
    expect(isSameLocalhostOrigin(new Headers({ host: 'localhost:3000' }), ORIGIN)).toBe(false);
  });

  it('restricts post-entry redirects to dashboard paths', () => {
    expect(safeDashboardPath('/dashboard/user', '/dashboard/user')).toBe('/dashboard/user');
    expect(safeDashboardPath('/dashboard/employee/codecraft-web', '/dashboard/user')).toBe('/dashboard/employee/codecraft-web');
    expect(safeDashboardPath('https://evil.example', '/dashboard/user')).toBe('/dashboard/user');
    expect(safeDashboardPath('//evil.example/dashboard/user', '/dashboard/user')).toBe('/dashboard/user');
    expect(safeDashboardPath('/login', '/dashboard/user')).toBe('/dashboard/user');
  });
});
