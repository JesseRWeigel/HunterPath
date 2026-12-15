import { useCallback, useEffect, useRef, useState } from "react";
import { audioManager } from "@/lib/audioManager";
import type { SoundName, MusicName } from "@/lib/audioManager";

/**
 * useAudio — manages sound/music state, syncs with audioManager singleton,
 * and handles first-interaction ambient music autoplay.
 */
export function useAudio() {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [volume, setVolume] = useState(0.7);
  const gameplayMusicChosen = useRef(false);

  // Sync audioManager with React state
  useEffect(() => {
    audioManager.soundEnabled = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    audioManager.musicEnabled = musicEnabled;
  }, [musicEnabled]);

  useEffect(() => {
    audioManager.volume = volume;
  }, [volume]);

  // Map legacy music names to MusicName type
  const playMusic = useCallback((musicName: string, loop: boolean = true) => {
    gameplayMusicChosen.current = true;
    const nameMap: Record<string, MusicName> = {
      ambient_music: "ambient",
      combat_music: "combat",
      victory_music: "victory_music",
      defeat_music: "defeat_music",
    };
    audioManager.playMusic(nameMap[musicName] ?? (musicName as MusicName), loop);
  }, []);

  const playSound = useCallback((soundName: string, volumeOverride?: number) => {
    audioManager.playSound(soundName as SoundName, volumeOverride);
  }, []);

  const stopMusic = useCallback(() => {
    gameplayMusicChosen.current = true;
    audioManager.stopMusic(true);
  }, []);

  const updateVolume = useCallback((newVolume: number) => {
    setVolume(newVolume);
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => !prev);
  }, []);

  const toggleMusic = useCallback(() => {
    setMusicEnabled((prev) => !prev);
  }, []);

  // Both the first gesture and the fallback timer only get one chance to fill
  // an empty soundtrack. Neither should override a gameplay music decision.
  useEffect(() => {
    const events = ["click", "touchstart", "keydown"] as const;
    const cleanup = () => {
      clearTimeout(timer);
      for (const event of events) document.removeEventListener(event, startMusic);
    };
    const startMusic = () => {
      cleanup();
      if (!gameplayMusicChosen.current && !audioManager.currentTrack) {
        audioManager.playMusic("ambient");
      }
    };
    const timer = setTimeout(startMusic, 2000);
    for (const event of events) document.addEventListener(event, startMusic);
    return cleanup;
  }, []);

  return {
    playSound,
    playMusic,
    stopMusic,
    soundEnabled,
    musicEnabled,
    volume,
    setSoundEnabled,
    setMusicEnabled,
    setVolume,
    updateVolume,
    toggleSound,
    toggleMusic,
  };
}
