# Renders de inspeção do Civic (estúdio + câmera apontada para um alvo). Não mexe no modelo.
# Uso: ns = {}; exec(open(shots.py).read(), ns); ns['shot']('frente_34', (3.2, -5.2, 1.2), (0, -0.6, 0.6), 50, r'...\x.png')
import bpy, math
from mathutils import Vector

VIEWS = {
    # nome: (posição da câmera, alvo, lente mm) — carro com a frente em -Y, motorista (esquerda) em +X
    'frente': ((0.0, -9.5, 0.95), (0.0, 0.0, 0.62), 50),
    'traseira': ((0.0, 9.5, 1.05), (0.0, 0.0, 0.66), 50),
    'esquerda': ((10.5, 0.0, 0.85), (0.0, 0.0, 0.66), 50),
    'direita': ((-10.5, 0.0, 0.85), (0.0, 0.0, 0.66), 50),
    'topo': ((0.0, 0.001, 15.0), (0.0, 0.0, 0.0), 50),
    'frente_34': ((5.6, -7.4, 1.55), (0.0, -0.25, 0.62), 50),
    'traseira_34': ((5.8, 7.2, 1.65), (0.0, 0.25, 0.66), 50),
    'interior': ((-0.30, 0.12, 1.13), (0.33, -0.75, 0.86), 18),     # da cabeça do passageiro para o painel
}


def _cam(name='Cam_Inspecao'):
    cam = bpy.data.objects.get(name)
    if cam is None:
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        bpy.context.scene.collection.objects.link(cam)
    return cam


def shot(view_or_loc, target=None, lens=None, out=None, res=(1600, 900), engine='BLENDER_EEVEE', samples=64, transparent=False):
    if isinstance(view_or_loc, str):
        loc, tgt, ln = VIEWS[view_or_loc]
    else:
        loc, tgt, ln = view_or_loc, target, lens
    sc = bpy.context.scene
    cam = _cam()
    cam.location = Vector(loc)
    d = Vector(tgt) - Vector(loc)
    cam.rotation_mode = 'QUATERNION'
    cam.rotation_quaternion = d.to_track_quat('-Z', 'Y')
    cam.data.lens = ln; cam.data.sensor_width = 36; cam.data.sensor_fit = 'HORIZONTAL'; cam.data.clip_start = 0.02; cam.data.clip_end = 200
    old = (sc.camera, sc.render.resolution_x, sc.render.resolution_y, sc.render.film_transparent, sc.render.engine,
           sc.render.resolution_percentage, sc.render.filepath)
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = transparent
    try:
        sc.render.engine = engine
    except TypeError:
        sc.render.engine = 'BLENDER_EEVEE_NEXT'
    try:
        sc.eevee.taa_render_samples = samples
    except Exception:
        pass
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)
    sc.camera, sc.render.resolution_x, sc.render.resolution_y, sc.render.film_transparent, sc.render.engine, \
        sc.render.resolution_percentage, sc.render.filepath = old
    return out
