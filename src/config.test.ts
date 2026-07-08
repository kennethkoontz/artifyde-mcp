import { describe, expect, test } from 'bun:test';
import { DEFAULT_URL, resolveConfig } from './config.js';

describe('resolveConfig', () => {
  test('defaults to the hosted URL with no credentials', () => {
    expect(resolveConfig({})).toEqual({ baseUrl: DEFAULT_URL });
  });

  test('reads ARTIFYDE_URL and strips a trailing slash', () => {
    expect(resolveConfig({ ARTIFYDE_URL: 'https://pr-12.example.com/' })).toEqual({
      baseUrl: 'https://pr-12.example.com',
    });
  });

  test('carries the bearer token and admin api key through', () => {
    expect(
      resolveConfig({ ARTIFYDE_TOKEN: 'vk_abc', ARTIFYDE_API_KEY: 'admin_key' }),
    ).toEqual({ baseUrl: DEFAULT_URL, token: 'vk_abc', apiKey: 'admin_key' });
  });

  test('treats blank/whitespace env values as unset', () => {
    expect(
      resolveConfig({ ARTIFYDE_URL: '  ', ARTIFYDE_TOKEN: '', ARTIFYDE_API_KEY: '   ' }),
    ).toEqual({ baseUrl: DEFAULT_URL });
  });

  test('trims surrounding whitespace on the token', () => {
    expect(resolveConfig({ ARTIFYDE_TOKEN: '  vk_abc  ' }).token).toBe('vk_abc');
  });
});
