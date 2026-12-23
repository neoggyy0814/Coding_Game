---
name: custom-hero-sprites
description: Use for the Python Adventure hero's non-pixel character views, right-facing eight-frame walk, or sprite quality checks in Art_Assets.
---

# Hero artwork

Read the [project specification](../../Codex提示詞_主角素材第一輪.md) for the requested stage only. Keep all writes under Art_Assets. Treat Python_Adventure and original references as read-only.

1. For generation, inspect the supplied references first. If both are missing, request them and stop generation. The map controls identity. The trial walk illustrates the side view only.
2. Use built-in imagegen with the original references. Check the right profile before deriving the four other views. Retain the profile and a short record of costume, proportions and color cues for each edit. Do not use paid CLI tools or external upload services.
3. Request all eight poses together, optionally in a 4 by 2 grid. Follow section 6.2 in reading order. Track the near right foot from leading contact in 01 to trailing contact in 05. Compare elbows against the opposite legs. Repair isolated errors with neighbors and the profile, regenerate the set for gait errors. Never substitute an idle pose for 01.
4. Follow sections 7–8 for processing. Exclude the upstream pixel-art scripts. Use one scale with premultiplied-alpha smooth resampling. Align the pelvis horizontally and the planted foot vertically. Preserve the rise and fall. At 512 px use (256, 471) and at least 16 px clear on every side. Shrink the whole set together if needed.
5. Pack in playback order as one row. Match the exact file list in section 8. Run section 9 checks including the 08 to 01 transition at all three speeds. Separate measured results from actual visual review. Report missing checks and native resolutions. Keep previews under work/hero and only requested PNGs under delivery/hero_v01.
