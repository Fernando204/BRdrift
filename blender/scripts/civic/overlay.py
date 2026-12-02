# Câmera reconstruída de uma foto de referência e render do modelo (fundo transparente) para sobrepor
# à foto fora do Blender. Uso: OVERLAY = dict(cam=<json da câmera>, out=<png>, name='Cam_Foto1')
import bpy, json, math
D = bpy.app.driver_namespace


def camera_from(cfg, name):
    cam = bpy.data.objects.get(name)
    if cam is None:
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        bpy.context.scene.collection.objects.link(cam)
    cam.location = cfg['loc']
    cam.rotation_mode = 'XYZ'
    cam.rotation_euler = cfg['euler']
    cam.data.sensor_fit = 'HORIZONTAL'
    cam.data.sensor_width = 36
    cam.data.lens = cfg['f_px'] * 36 / cfg['W']
    cam.data.clip_end = 200
    return cam


def render_overlay(cam_json, out, name, engine='BLENDER_WORKBENCH'):
    cfg = json.load(open(cam_json))
    sc = bpy.context.scene
    cam = camera_from(cfg, name)
    old = (sc.camera, sc.render.resolution_x, sc.render.resolution_y, sc.render.film_transparent, sc.render.engine,
           sc.render.resolution_percentage, sc.render.filepath)
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = cfg['W'], cfg['H']
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.engine = engine
    if engine == 'BLENDER_WORKBENCH':
        sh = sc.display.shading
        sh.light = 'STUDIO'; sh.color_type = 'MATERIAL'; sh.show_cavity = False
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)
    sc.camera, sc.render.resolution_x, sc.render.resolution_y, sc.render.film_transparent, sc.render.engine, \
        sc.render.resolution_percentage, sc.render.filepath = old
    return out
