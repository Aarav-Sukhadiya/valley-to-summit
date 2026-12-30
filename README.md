# Valley to summit

A walk up a mountain in the browser, from a misty meadow at dawn to the summit under the northern lights. Made with three.js.

**[Open it in your browser](https://aarav-sukhadiya.github.io/valley-to-summit/)**

![The falls](docs/falls.jpg)
![The mirror lake](docs/lake.jpg)
![High camp](docs/camp.jpg)
![The summit](docs/summit.jpg)

Run `./start.sh`, then scroll. Click the dots or press the left and right arrow keys to travel between viewpoints. It opens http://localhost:8084; Ctrl+C stops it. The page reloads itself when you change a file. Needs internet, because three.js loads from a CDN.

Stay at a viewpoint for a few seconds and something happens there. Add `?calm` to the address to turn that off.

- `route.json`: where the path, river, lake and falls run (a river point's fourth number is half its width). Run `tools/make-terrain.sh` after changing it (needs gcc)
- `tour.js`: the viewpoints and where the camera looks
- `moments.js`: what happens when you stay at a viewpoint
- `air.js`: the time of day along the climb (`DAY`, `MIST`), the sky, stars and northern lights, haze and mountain shadows
- `ground.js`: grass, forest floor, rock and snow on the land
- `plants.js`: trees, and the grasses, flowers, ferns and shrubs (`SPECIES`: how many, how tall and where each grows)
- `water.js`: the lake, river and falls
- `clouds.js`: the cloud layer and the morning mist
- `climbers.js`: climbers, ropes, ladders and gear
- `weather.js`: blowing snow, avalanches and the ibex on the ridge
- `ice.js`, `camp.js`, `life.js`: the glacier's ice cave; the camp and the cairns along the trail; birds, butterflies, snow and pollen
- `main.js`: rocks, logs and stumps (amounts at the top), and everything put together
- `world.js`: the land's height and the route
- `lod.js`: draws only what is in view, with simpler versions of things further away

Models and textures in `assets/` are from Poly Haven (CC0, free for any use), shrunk for the web. The mountains (`terrain.bin.gz`), birds, ice and tents are made by the code here.
