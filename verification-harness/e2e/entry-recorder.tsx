import React from "react";
import { createRoot } from "react-dom/client";
import { AudioExtraTool } from "@/components/engines/audio-extra-tools";
createRoot(document.getElementById("root")!).render(<AudioExtraTool mode="audio-recorder" />);
