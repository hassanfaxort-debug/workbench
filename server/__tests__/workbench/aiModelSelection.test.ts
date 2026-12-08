import { describe, expect, test } from 'bun:test';
import { getFallbackTemplatesForProvider, inferModelCapabilities } from '../../../shared/lib/modelTemplates';
import { normalizeGoogleModelKey } from '../../aiServer/providers/LLMProvider';

describe('AI Model Templates & Fallback Selection', () => {
  test('getFallbackTemplatesForProvider returns provider-appropriate model IDs including Gemini 4 series', () => {
    const googleModels = getFallbackTemplatesForProvider('google');
    expect(googleModels.length).toBeGreaterThanOrEqual(8);
    expect(googleModels[0].modelKey).toBe('gemini-4-carbon');
    expect(googleModels.some((m) => m.modelKey === 'gemini-4-neon')).toBe(true);
    expect(googleModels.some((m) => m.modelKey === 'gemini-4-hydrogen')).toBe(true);
    expect(googleModels.some((m) => m.modelKey === 'gemini-3.8-flash')).toBe(true);
    expect(googleModels.some((m) => m.modelKey === 'gemini-3.5-flash-lite')).toBe(true);
    for (const m of googleModels) {
      expect(/\s/.test(m.modelKey)).toBe(false);
    }

    const deepseekModels = getFallbackTemplatesForProvider('deepseek');
    expect(deepseekModels.some((m) => m.modelKey === 'deepseek-chat')).toBe(true);

    const openaiModels = getFallbackTemplatesForProvider('openai');
    expect(openaiModels.some((m) => m.modelKey === 'gpt-4o-mini')).toBe(true);

    const customModels = getFallbackTemplatesForProvider('custom');
    expect(customModels.length).toBeGreaterThan(0);
  });

  test('inferModelCapabilities infers inference and multimodal flags for Gemini 4 and 3 models', () => {
    const neonCaps = inferModelCapabilities('gemini-4-neon');
    expect(neonCaps.inference).toBe(true);
    expect(neonCaps.tools).toBe(true);
    expect(neonCaps.image).toBe(true);
    expect(neonCaps.video).toBe(true);
    expect(neonCaps.audio).toBe(false);

    const carbonCaps = inferModelCapabilities('gemini-4-carbon');
    expect(carbonCaps.inference).toBe(true);
    expect(carbonCaps.tools).toBe(true);
  });

  test('normalizeGoogleModelKey normalizes accidental uppercase Gemini model IDs without mutating custom paths', () => {
    expect(normalizeGoogleModelKey('Gemini-4-Neon')).toBe('gemini-4-neon');
    expect(normalizeGoogleModelKey('  Gemini-4-Carbon  ')).toBe('gemini-4-carbon');
    expect(normalizeGoogleModelKey('tunedModels/MyCustomTuning')).toBe('tunedModels/MyCustomTuning');
  });
});
