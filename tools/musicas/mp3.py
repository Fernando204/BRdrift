"""WAV -> MP3 das músicas das pistas, com o codificador que já vem no Blender:

blender -b --factory-startup -P tools/musicas/mp3.py -- <pasta dos WAV> <pasta de saída>
"""
import glob, os, sys
import aud

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
for path in sorted(glob.glob(os.path.join(src, '*.wav'))):
    dest = os.path.join(out, os.path.basename(path)[:-4] + '.mp3')
    aud.Sound(path).write(dest, 44100, aud.CHANNELS_STEREO, aud.FORMAT_S16, aud.CONTAINER_MP3, aud.CODEC_MP3, 144000)
    print('MP3', os.path.basename(dest), os.path.getsize(dest) // 1024, 'KB')
