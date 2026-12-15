import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAudio } from "./useAudio";

const manager = vi.hoisted(() => ({
  soundEnabled: true,
  musicEnabled: true,
  volume: 0.7,
  currentTrack: null as string | null,
  playMusic: vi.fn(),
  stopMusic: vi.fn(),
  playSound: vi.fn(),
}));
vi.mock("@/lib/audioManager", () => ({ audioManager: manager }));

beforeEach(() => {
  vi.useFakeTimers();
  manager.currentTrack = null;
  manager.playMusic.mockClear();
  manager.stopMusic.mockClear();
});

afterEach(() => vi.useRealTimers());

describe("HunterPath startup music", () => {
  it("does not replace the selected combat track after startup", () => {
    const { result } = renderHook(() => useAudio());
    act(() => result.current.playMusic("combat_music"));
    act(() => document.dispatchEvent(new Event("click")));
    act(() => vi.advanceTimersByTime(2000));
    expect(manager.playMusic.mock.calls).toEqual([["combat", true]]);
  });

  it("starts ambient only once when no gameplay music has been selected", () => {
    renderHook(() => useAudio());
    act(() => document.dispatchEvent(new Event("keydown")));
    act(() => vi.advanceTimersByTime(2000));
    expect(manager.playMusic.mock.calls).toEqual([["ambient"]]);
  });

  it("does not restart music after the game asks to stop or unmounts", () => {
    const first = renderHook(() => useAudio());
    act(() => first.result.current.stopMusic());
    act(() => vi.advanceTimersByTime(2000));
    first.unmount();
    const second = renderHook(() => useAudio());
    second.unmount();
    act(() => vi.advanceTimersByTime(2000));
    expect(manager.playMusic).not.toHaveBeenCalled();
  });
});
