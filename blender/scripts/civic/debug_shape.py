# Visualização rápida da forma (superfícies inteiras, sem painéis): para comparar com as fotos.
import bpy, os, numpy as np
D = bpy.app.driver_namespace
HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else D['civic_dir']
def load(name, key):
    ns = {'__file__': os.path.join(HERE, name + '.py')}
    exec(open(os.path.join(HERE, name + '.py'), encoding='utf-8').read(), ns)
    D[key] = ns
    return ns
G = load('geom', 'civic_geom'); SH = load('shape', 'civic_shape')
col = G['collection']('Civic_Debug')
for o in list(col.objects): bpy.data.objects.remove(o)
mat = bpy.data.materials.get('dbg') or bpy.data.materials.new('dbg')
mat.diffuse_color = (0.75, 0.76, 0.78, 1)
glass = bpy.data.materials.get('dbg_glass') or bpy.data.materials.new('dbg_glass')
glass.diffuse_color = (0.1, 0.15, 0.2, 1)
def both(name, Gr, m, flip=False):
    a = G['grid_mesh'](name + '_L', Gr, m, flip=flip, coll=col)
    R = Gr.copy(); R[..., 0] *= -1
    G['grid_mesh'](name + '_R', R, m, flip=not flip, coll=col)
# faixa
nu, nz = 260, 40
u = np.linspace(0, SH['L'], nu)
zb, zt = SH['Z_BOT'](u), SH['Z_TOP'](u)
w = np.linspace(0, 1, nz)
Z = zb[:, None] + (zt - zb)[:, None] * w[None, :]
band = SH['S'](np.repeat(u[:, None], nz, 1), Z)
both('Faixa', band, mat)
both('Capo', SH['hood_patch'](40, 24, 0), mat, flip=True)
both('Porta_Malas', SH['trunk_patch'](24, 20), mat, flip=True)
both('Para_Brisa', SH['windshield_patch'](24, 20), glass, flip=True)
both('Teto', SH['roof_patch'](30, 20), mat, flip=True)
both('Vigia', SH['backlight_patch'](22, 20), glass, flip=True)
both('Cabine_Lateral', SH['cabin_side'](60, 16), glass, flip=False)
# rodas de referência
for y in (SH['AXLE_F'], SH['AXLE_R']):
    for s in (1, -1):
        bpy.ops.mesh.primitive_cylinder_add(radius=SH['TIRE_R'], depth=0.185, location=(s * SH['TRACK_F'] / 2, y, SH['TIRE_R']), rotation=(0, np.pi / 2, 0))
        o = bpy.context.active_object; o.name = 'dbg_roda'
        for c in o.users_collection: c.objects.unlink(o)
        col.objects.link(o)
print('L =', round(SH['L'], 3), 'T(0)=', SH['T'](0.0), 'T(L)=', SH['T'](SH['L']))
