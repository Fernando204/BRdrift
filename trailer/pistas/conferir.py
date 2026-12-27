"""Confere os MP4: duração, tamanho, volume do som por trecho e uma folha com quadros tirados do próprio vídeo.

blender -b --factory-startup -P conferir.py -- <pasta da folha> <arquivo.mp4 ...>
"""
import os, sys
import aud, bpy
import numpy as np

out, *files = sys.argv[sys.argv.index('--') + 1:]
N, COLS, W, H = 20, 5, 384, 216
for path in files:
    path = os.path.abspath(path)
    name = os.path.basename(path)[:-4]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    clip = bpy.data.movieclips.load(path)
    total, size = clip.frame_duration, tuple(clip.size)
    snd = aud.Sound(path); d = snd.data(); rate = int(snd.specs[0]); mono = d.mean(axis=1); k = rate * 4
    print('VIDEO', name, size, round(clip.fps, 2), 'fps', round(total / clip.fps, 1), 's', round(os.path.getsize(path) / 1e6, 1), 'MB | som', round(len(d) / rate, 1), 's pico', round(float(np.abs(d).max()), 2),
          'dB/4s', [round(20 * np.log10(np.sqrt(np.mean(mono[i:i + k] ** 2)) + 1e-6)) for i in range(0, len(mono) - k // 2, k)], flush=True)
    sc = bpy.context.scene; r = sc.render
    r.resolution_x, r.resolution_y, r.resolution_percentage, r.use_sequencer = W * COLS, H * (N // COLS), 100, True
    sc.view_settings.view_transform = 'Standard'
    strips = sc.sequence_editor_create().strips
    for i in range(N):
        f = int((i + 0.5) * total / N)
        s = strips.new_movie(f'q{i}', path, channel=i + 1, frame_start=1 - f, fit_method='ORIGINAL')
        s.frame_final_end = 2; s.frame_final_start = 1
        s.blend_type = 'ALPHA_OVER'
        s.transform.scale_x = s.transform.scale_y = W / size[0]
        s.transform.offset_x = (i % COLS + 0.5) * W - W * COLS / 2
        s.transform.offset_y = H * (N // COLS) / 2 - (i // COLS + 0.5) * H
    sc.frame_set(1)
    r.image_settings.file_format = 'JPEG'
    r.filepath = os.path.join(out, 'folha_' + name + '.jpg')
    bpy.ops.render.render(write_still=True)
