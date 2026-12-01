"""Renderiza quadros soltos do trailer.blend em JPEG (meia resolução) para conferir a montagem."""
import bpy, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
frames = [int(x) for x in sys.argv[sys.argv.index('--') + 1:]] if '--' in sys.argv else [50, 150, 212, 230, 390, 540, 660, 720, 800, 980, 1060, 1120, 1200, 1270, 1500, 1600, 1700]
scene = bpy.context.scene
r = scene.render
try:
    r.image_settings.media_type = 'IMAGE'
except Exception:
    pass
r.image_settings.file_format = 'JPEG'
r.image_settings.quality = 82
r.resolution_percentage = 50
os.makedirs(os.path.join(HERE, 'prev'), exist_ok=True)
for f in frames:
    scene.frame_set(f + 1)
    r.filepath = os.path.join(HERE, 'prev', f'f{f:04d}.jpg')
    bpy.ops.render.render(write_still=True)
print('PREVIEW OK')
