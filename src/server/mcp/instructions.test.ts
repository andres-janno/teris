import { describe, it, expect } from 'vitest';
import { DEFAULT_MCP_INSTRUCTIONS, MCP_INSTRUCTIONS_MAX } from './instructions';
import { ALL_TOOLS } from './server';

describe('DEFAULT_MCP_INSTRUCTIONS', () => {
  it('mahub pikkusepiiri sisse', () => {
    expect(DEFAULT_MCP_INSTRUCTIONS.trim().length).toBeGreaterThan(0);
    expect(DEFAULT_MCP_INSTRUCTIONS.length).toBeLessThanOrEqual(MCP_INSTRUCTIONS_MAX);
  });

  it('katab kõik registreeritud MCP tööriistad', () => {
    const missing = ALL_TOOLS.map((t) => t.name).filter((name) => !new RegExp(`\\b${name}\\b`).test(DEFAULT_MCP_INSTRUCTIONS));
    expect(missing).toEqual([]);
  });

  it('ei viita olematutele tööriistanimedele', () => {
    const known = new Set(ALL_TOOLS.map((t) => t.name));
    const mentioned = [...DEFAULT_MCP_INSTRUCTIONS.matchAll(/\b(?:list|get|create|update|delete|summarize|weather)_[a-z0-9_]+\b/g)].map((m) => m[0]);
    const unknown = [...new Set(mentioned)].filter((name) => !known.has(name));
    expect(unknown).toEqual([]);
  });
});
