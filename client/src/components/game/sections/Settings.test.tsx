import { it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Settings } from "./Settings";

it("names the desktop audio controls and lets players toggle them by keyboard", async () => {
  const user = userEvent.setup();
  const setSound = vi.fn();
  const setMusic = vi.fn();
  render(<Settings open onOpenChange={vi.fn()} volume={0.5} onSetVolume={vi.fn()}
    soundEnabled onSetSoundEnabled={setSound} musicEnabled={false} onSetMusicEnabled={setMusic}
    onExportSave={vi.fn()} onImportSave={vi.fn()} onDeleteSave={vi.fn()} />);
  expect(screen.getByRole("slider", { name: "Volume" })).toHaveValue("0.5");
  const sound = screen.getByRole("switch", { name: "Sound Effects" });
  const music = screen.getByRole("switch", { name: "Music" });
  sound.focus();
  await user.keyboard(" ");
  music.focus();
  await user.keyboard(" ");
  expect(setSound).toHaveBeenCalledWith(false);
  expect(setMusic).toHaveBeenCalledWith(true);
});
