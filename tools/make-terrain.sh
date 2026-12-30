#!/bin/sh
# Makes the mountains again after a change to route.json or make-terrain.c. Needs gcc. Takes under a minute.
# Give a file name to also get a shaded picture: tools/make-terrain.sh map.pgm
picture="${1:+$(realpath "$1")}"
cd "$(dirname "$0")/.." || exit 1
work="$(mktemp -d)" && trap 'rm -rf "$work"' EXIT
gcc -O3 -march=native -ffast-math -fopenmp -w tools/make-terrain.c -o "$work/make" -lm &&
"$work/make" route.json "$work/terrain.bin" $picture && gzip -9nc "$work/terrain.bin" > assets/terrain.bin.gz && ls -lh assets/terrain.bin.gz
