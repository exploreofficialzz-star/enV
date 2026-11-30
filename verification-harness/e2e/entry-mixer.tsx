import React from "react";
import { createRoot } from "react-dom/client";
import { AudioMusicStudio } from "@/components/engines/audio-music-studio";
createRoot(document.getElementById("root")!).render(<AudioMusicStudio mode="music-stem-mixer" />);
