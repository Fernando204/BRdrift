"""Confere o MP4 renderizado: duração, resolução, quadros de amostra e o volume da trilha por trecho."""
import bpy, aud, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MP4 = os.path.join(os.path.dirname(HERE), 'BR-Drift_trailer.mp4')
clip = bpy.data.movieclips.load(MP4)
print('VIDEO', clip.size[:], clip.fps, clip.frame_duration, round(clip.frame_duration / clip.fps, 2), 's',
      round(os.path.getsize(MP4) / 1e6, 1), 'MB')
snd = aud.Sound(MP4)
d = snd.data()
rate = int(snd.specs[0])
mono = d.mean(axis=1)
print('AUDIO', rate, d.shape, 'pico', round(float(np.abs(d).max()), 3))
step = int(rate * 52 / 30)          # um compasso
print('RMS/compasso', ' '.join(f'{20 * np.log10(np.sqrt(np.mean(mono[i:i + step] ** 2)) + 1e-9):.0f}' for i in range(0, len(mono), step)))

# quadros de amostra do próprio MP4
scene = bpy.context.scene
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 960, 540, 100
try:
    scene.render.image_settings.media_type = 'IMAGE'
except Exception:
    pass
scene.render.image_settings.file_format = 'JPEG'
scene.view_settings.view_transform = 'Standard'
seq = scene.sequence_editor_create()
s = seq.strips.new_movie('mp4', MP4, channel=1, frame_start=1, fit_method='FIT')
os.makedirs(os.path.join(HERE, 'check'), exist_ok=True)
for f in (10, 120, 215, 300, 400, 700, 760, 850, 1000, 1240, 1300, 1490, 1650, 1800):
    scene.frame_set(f + 1)
    scene.render.filepath = os.path.join(HERE, 'check', f'm{f:04d}.jpg')
    bpy.ops.render.render(write_still=True)
print('VERIFY OK')
