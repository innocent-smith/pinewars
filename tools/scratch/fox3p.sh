# The third-person fox in its bow poses, one row each.
cd /home/jake/pinewars; S=/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad
npx esbuild tools/scratch/models.js --bundle --format=esm --outfile=tools/scratch/models.bundle.js --log-level=error
for p in idle run strikeA windA nock45; do VW=1680 VH=460 node tools/scratch/models-shot.mjs 0 $p $S/f3-$p.png fox; done
ffmpeg -loglevel error -y -i $S/f3-idle.png -i $S/f3-run.png -i $S/f3-windA.png -i $S/f3-strikeA.png -i $S/f3-nock45.png -filter_complex "[0][1][2][3][4]vstack=inputs=5,scale=1120:-1" -frames:v 1 $S/f3.png
