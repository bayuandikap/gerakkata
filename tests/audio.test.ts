import { describe, expect, it } from "vitest";
import {
  clampAudioVolume,
  DEFAULT_MUSIC_VOLUME,
  DEFAULT_SFX_VOLUME,
} from "../src/lib/media/audio-settings";

describe("audio volume helpers", () => {
  it("keeps defaults within 0..1 and clamps stored values safely", () => {
    expect(DEFAULT_MUSIC_VOLUME).toBe(0.18);
    expect(DEFAULT_SFX_VOLUME).toBe(0.45);
    expect(clampAudioVolume(0.3, 0.18)).toBe(0.3);
    expect(clampAudioVolume(0, 0.18)).toBe(0);
    expect(clampAudioVolume(1, 0.18)).toBe(1);
    expect(clampAudioVolume(-1, 0.18)).toBe(0);
    expect(clampAudioVolume(2, 0.18)).toBe(1);
    expect(clampAudioVolume(Number.NaN, 0.18)).toBe(0.18);
    expect(clampAudioVolume("0.5", 0.18)).toBe(0.18);
    expect(clampAudioVolume(undefined, 0.45)).toBe(0.45);
  });
});
