// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The browser loads this standalone worklet outside the main JS context.
const source = readFileSync(new URL("../../public/vad-processor.js", import.meta.url), "utf8");

describe("voice activity worklet", () => {
  let processor;
  let scope;

  beforeEach(() => {
    scope = {
      currentTime: 0,
      AudioWorkletProcessor: class {
        port = { postMessage: vi.fn() };
      },
      registerProcessor(name, Processor) {
        expect(name).toBe("vad-processor");
        processor = new Processor();
      },
    };
    runInNewContext(source, scope, { filename: "vad-processor.js" });
  });

  function processBlock(level) {
    // Both audio arrays are indexed by port, channel, then sample.
    const input = [[new Float32Array(128).fill(level)]];
    const output = [[new Float32Array(128).fill(1)]];
    processor.process(input, output);
    return output[0][0];
  }

  it("mutes quiet input, then fades a sudden voice in without clipping the block", () => {
    expect(processBlock(0.001).every((sample) => sample === 0)).toBe(true);
    const onset = processBlock(0.2);
    expect(onset[0]).toBeCloseTo(0.04);
    expect(onset[127]).toBeCloseTo(0.04);
    for (let i = 0; i < 4; i++) processBlock(0.2);
    expect(processBlock(-0.2)[0]).toBeCloseTo(-0.2);
  });

  it("holds through a pause and smoothly silences the output after the hold expires", () => {
    for (let i = 0; i < 5; i++) processBlock(0.2);
    for (let i = 0; i < processor.holdTime; i++) processBlock(0.001);
    expect(processor.isOpen).toBe(true);
    const release = processBlock(0.001);
    expect(processor.isOpen).toBe(false);
    expect(release[0]).toBeCloseTo(0.0008, 6);
    for (let i = 0; i < 6; i++) processBlock(0.001);
    expect(processBlock(0.001)[0]).toBe(0);
  });

  it("clears a disconnected input instead of replaying samples or holding the gate open", () => {
    processBlock(0.2);
    const output = [[new Float32Array(128).fill(1)]];
    expect(processor.process([[]], output)).toBe(true);
    expect(output[0][0].every((value) => value === 0)).toBe(true);
    expect(processBlock(0.001)[0]).toBe(0);
    expect(processor.process([], [])).toBe(true);
  });

  it("reports RMS, threshold and gate state at most once per 50 ms", () => {
    processBlock(0.001);
    scope.currentTime = 128 / 48000;
    processBlock(0.2);
    expect(processor.port.postMessage).toHaveBeenCalledOnce();
    scope.currentTime = 0.05;
    processBlock(0.2);
    expect(processor.port.postMessage).toHaveBeenCalledTimes(2);
    const [reading] = processor.port.postMessage.mock.calls[1];
    expect(reading.volume).toBeCloseTo(0.2);
    expect(reading.threshold).toBeGreaterThan(0);
    expect(reading.isOpen).toBe(true);
  });
});
