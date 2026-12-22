import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

async function loggerWith(level: string) {
  vi.stubEnv('LOG_LEVEL', level);
  vi.resetModules();
  const { createLogger } = await import('@/lib/logger');
  return createLogger('Test');
}

describe('LOG_LEVEL', () => {
  const out = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };

  beforeEach(() => {
    delete (globalThis as { decidarrLogLevelWarned?: boolean }).decidarrLogLevelWarned;
    vi.spyOn(console, 'log').mockImplementation(out.log);
    vi.spyOn(console, 'warn').mockImplementation(out.warn);
    vi.spyOn(console, 'error').mockImplementation(out.error);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('is read without regard to case', async () => {
    const logger = await loggerWith('ERROR');
    logger.info('quiet');
    logger.error('loud');
    expect(out.log).not.toHaveBeenCalled();
    expect(out.error).toHaveBeenCalledOnce();
    expect(out.warn).not.toHaveBeenCalled();
  });

  it.each(['verbose', 'toString'])('falls back to info and warns once about %s', async (value) => {
    const logger = await loggerWith(value);
    await loggerWith(value);
    logger.debug('quiet');
    logger.info('kept');
    logger.error('loud');
    expect(out.log).toHaveBeenCalledOnce();
    expect(out.error).toHaveBeenCalledOnce();
    expect(out.warn).toHaveBeenCalledOnce();
    expect(out.warn.mock.calls[0][0]).toContain(value);
  });
});
