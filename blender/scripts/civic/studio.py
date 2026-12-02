# Estúdio de inspeção (não exportado): céu físico para reflexos, sol, luzes de estúdio e piso.
import bpy, math


def setup():
    sc = bpy.context.scene
    col = bpy.data.collections.get('Estudio') or bpy.data.collections.new('Estudio')
    if col.name not in sc.collection.children: sc.collection.children.link(col)
    w = sc.world or bpy.data.worlds.new('Mundo')
    sc.world = w; w.use_nodes = True
    nt = w.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs['Strength'].default_value = 0.9
    try:
        sky = nt.nodes.new('ShaderNodeTexSky')
        for t in ('MULTIPLE_SCATTERING', 'NISHITA', 'PREETHAM'):
            try: sky.sky_type = t; break
            except Exception: pass
        try: sky.sun_elevation = math.radians(35); sky.sun_rotation = math.radians(140)
        except Exception: pass
        nt.links.new(sky.outputs['Color'], bg.inputs['Color'])
        bg.inputs['Strength'].default_value = 0.16
    except Exception:
        bg.inputs['Color'].default_value = (0.6, 0.65, 0.72, 1)
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
    def light(name, kind, loc, rot, energy, size=None, color=(1, 1, 1)):
        ob = bpy.data.objects.get(name)
        if ob is None:
            ob = bpy.data.objects.new(name, bpy.data.lights.new(name, kind)); col.objects.link(ob)
        ob.location = loc; ob.rotation_euler = [math.radians(a) for a in rot]
        ob.data.energy = energy; ob.data.color = color
        if size and kind == 'AREA': ob.data.size = size
        return ob
    light('Sol', 'SUN', (0, 0, 10), (40, 0, 135), 2.2)
    light('Area_Cima', 'AREA', (0, 0, 5), (0, 0, 0), 350, 5)
    light('Area_Esq', 'AREA', (5, -2, 2.2), (70, 0, 65), 180, 3)
    light('Area_Dir', 'AREA', (-5, 2, 2.2), (70, 0, -115), 140, 3)
    floor = bpy.data.objects.get('Piso')
    if floor is None:
        me = bpy.data.meshes.new('Piso'); me.from_pydata([(-12, -12, 0), (12, -12, 0), (12, 12, 0), (-12, 12, 0)], [], [(0, 1, 2, 3)])
        floor = bpy.data.objects.new('Piso', me); col.objects.link(floor)
        m = bpy.data.materials.new('Piso_Estudio'); m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = (0.32, 0.30, 0.28, 1); b.inputs['Roughness'].default_value = 0.8
        me.materials.append(m)
    try:
        sc.eevee.use_shadows = True
    except Exception:
        pass
    return col
