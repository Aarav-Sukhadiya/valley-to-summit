# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

A scroll-driven three.js scene: the camera walks from a valley up to a summit while the day passes from dawn to night, pausing at captioned viewpoints. Sister of `../beach-to-deep-sea` (tour, captions, `lod.js`, `start.sh` come from there) and `../pandora-forest`.

## Running

`./start.sh [port]` serves the folder without caching, reloads the open page when a file changes, and opens the browser (default port 8084). No build step, linter or tests: plain ES modules, checked by looking at the page and its console. three.js 0.188.0 comes from a CDN through the import map in `index.html`.

Address options: `?stats` puts `stats.renderer.info`, `stats.camera` and `__stops` (scroll fraction of each viewpoint) on `window`; `?sharp` keeps full resolution; `?calm` turns the moments off. Expect 5 to 12 million triangles per frame.

## The land

- `tools/make-terrain.sh [picture.pgm]` compiles `make-terrain.c`, which reads `route.json` and writes `assets/terrain.bin.gz` (about 10 seconds). Rerun it after any change to `route.json`. The optional picture shows the shape without opening the page.
- It holds a near map (2048², 2 m per cell, 4 km wide), a far map (1024², 24 km wide), and masks: water ran, open/sheltered, soil, glacier. Both maps are centred on x = 0, z = -1000.
- Order in the C program: `land()` (shape around the route) → `rain()` and `slide()` (erosion) → `finish()` (crags, glacier, falls, lake, path, camp shelf, river bed). Anything that must have an exact shape belongs in `finish()`.
- `rain()` is only stable with enough sediment put back; lowering its capacity or deposit factors makes it dig endless holes (heights turn to NaN).
- `groundHeight(x, z)` in `world.js`, `heightGLSL` beside it and `sample()` in C are the same cubic B-spline. Keep them in step, along with the map sizes.
- `rounded()` in `world.js` and `curve()` in C are the same curve through the route's points.

The journey runs towards negative z, from z = 60 to -1958, which is the highest point of the summit (`finish()` in the C program keeps everything around it lower). Route heights are ground heights; the camera adds `EYE`.

## Light and air (`air.js`)

- `DAY` is the time of day, keyed by the camera's z; `FOG` is the valley's ground mist, which thins gradually along the walk; `MIST` is the cloud layer. The layer should only change height where its cover is 0, or it sweeps over the camera.
- `uSun` is where light comes from and becomes the moon at night; they swap while neither gives light. `uSunset` always follows the sun and colours the sky.
- `alpine(material, options)` patches a standard material with haze, mountain shadows (`mountainSun`), wind, and snow above the snow line. All solid things go through it; custom `ShaderMaterial`s use `airGLSL` and call `hazed()` themselves. There is no three.js fog and no environment map.
- `alpine()` throws if a three.js shader line it replaces is missing, so an upgrade fails loudly. The program cache key contains the source of every option, not the values of `uniforms`.
- Materials whose vertices move need `shadowTwin()` with the same options as `customDepthMaterial`.
- `MountainShade` redraws a map of how high the mountains' shadows reach whenever the sun moves. The normal shadow map only covers about 45 m around the camera.
- `hash2()` uses whole numbers on purpose: a version with fractions left visible edges in the sky. It exists twice (`air.js`, and in `carpet()` in `plants.js`) and must match, or grass and ground disagree.

## Drawing

- `ground.js`: nine rings of squares that follow the camera, displaced in the vertex shader. `groundKind()` decides grass, woods, rock and snow; grass and flowers use it too.
- Trees (`makeForest`): two versions by distance, then a picture each. Over the distances in `FADE` one version dissolves into the next: both are drawn, and `vShow` shares the pixels between them. `forest.follow()` must list a tree at both levels for that whole stretch, and `MOST` must have room, or trees turn see-through.
- The tree pictures (8 sides, colour plus facing) are baked from the simpler version with the same cut-off, tint and normals. Change the needles' look and the bake together, or trees change colour as you approach.
- Small plants (`makeUndergrowth`): each entry in `SPECIES` is a pattern that wraps around the camera, placed in the vertex shader; its `keep` code decides where it grows. Real scans up to `near` metres, crossed pictures from an atlas drawn at startup beyond that.
- The atlas in `plants.js` (`COLUMNS` x `ROWS`) needs one cell per picture; make it larger when `SPECIES` grows. Tree heights come in tiers (saplings to old giants) in the forest's placement code; `aLook.w` is the width factor, which the far pictures need too.
- Detail changes must never be visible. Trees dissolve over `FADE`, scaled by their height (`USUAL`), so all change at the same size on screen; undergrowth dissolves with `vMix`; tree shadows fade in towards the middle of the shadow area (`lightChunk` in `air.js`).
- Loading: the screen is plain HTML in `index.html` and works before three.js arrives. `main.js` reports with `loading(share, text)` and calls `breathe()` so it can draw. At the end it renders the whole walk once (`ahead1`), so nothing is prepared while scrolling. The trail's points were computed from `route.json`; redo them if the route changes.
- Tree colours: `shadeOf()` in `plants.js` gives each tree its green, and `vCrown` its thickness. The real trees and the far pictures must both use them, or the change of detail shows.
- `climbers.js`: people, ropes, ladders and gear. One mesh for everyone; `aBone` and `aPose` drive a small skeleton in the vertex shader. `TEAMS` are the routes they walk (z, metres right of the trail), kept some way off the camera. `WALL` is the ice block that `ice.js` builds for the ice climber. No flags anywhere, by the owner's wish.
- `weather.js`: snow blowing off peaks and over the ground, avalanches (one every 71 s per place) and the ibex.
- `ground.js`: `relief()` bends steep rock near the camera, in the picture only; `groundHeight()` doesn't know about it, so nothing should be placed on such steep rock. `slopeOf()` turns per-pixel heights into relief for cliffs far away; `fill` lights cliffs in the shade. `uPath` holds distance, wear and the signed offset from the trail.
- `water.js`: the river is a `Reflector` moved by `river.follow(z)`. Its pattern is carried downstream in two copies that fade into each other; only the river above the falls is hidden from below. The falls are sheets from back to front, the first one solid, each swelling in the vertex shader (`bulge`). They take their edge from `groundHeight()`, so they fit the land after `route.json` changes. The rainbow is a 42 degree circle around the point opposite the sun as seen from the camera, so it moves with the visitor; it depends on the sun's place in `DAY`.
- `toRiver()` is metres from the water's edge, negative in the water. River points in `route.json` are `[x, y, z, half width]`.
- Rocks, logs, stumps: `spread()` in `main.js` → `scatter()` in `lod.js`. Changing matrices afterwards does nothing.
- Layer 1 holds things that are left out of the lake's reflection. The lake renders the scene a second time when it is in view.
- Order: scene → `Clouds` (needs the depth texture) → `nearby` scene with snow and pollen → bloom → output.
- Pictures drawn once at startup go through `drawOnce()`, so they are redrawn after a lost graphics context.
- `keepSmooth()` lowers resolution on slow machines, so a blurry picture may be that. `prefers-reduced-motion` freezes time at 0 and turns moments off.

## Placement

Random placement uses `withSeed()`, so sections don't shift each other. `SIGHTS` in `world.js` keeps trees out of the views from the viewpoints; update it when moving a stop. `CUES` in `moments.js` has one entry per entry in `STOPS`, in the same order. `CAVE` (`ice.js`) and `CAMP` (`camp.js`) have matching places in `finish()` and in `ground.js` (the cave's blue floor).

## Assets

Poly Haven (CC0), shrunk for the web. Texture pairs are named `<name>-color.webp` and `<name>-normal.webp`, as `surface()` expects; snow has only a normal map.
