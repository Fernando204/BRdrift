"""Modela as rodas esportivas da biblioteca de rodas (blender/rodas.blend).

Cada roda é um Empty "Roda_<id>" na origem com as malhas como filhas (uma por material). Convenção
(igual às rodas dos carros): eixo da roda no X do Blender, face de fora virada para +X (roda do lado
esquerdo do carro), centro do cubo na origem. Medidas de referência: pneu 205/45 R17 (raio 0,31 m);
no jogo a roda é redimensionada para o raio e a largura do pneu original de cada carro.

Rodar no Blender (Scripting) com blender/rodas.blend aberto: exec(open(<este arquivo>).read()).
"""
import math
import bmesh
import bpy
from mathutils import Vector

SEGS = 48
COL = bpy.data.collections.get('Rodas') or bpy.data.collections.new('Rodas')
if COL.name not in bpy.context.scene.collection.children:
    bpy.context.scene.collection.children.link(COL)


# ----------------------------------------------------------------------------- materiais
def material(name, color, metallic, roughness):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    m.diffuse_color = (*color, 1)
    return m


def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


MAT = {
    'pneu': material('Pneu_Esportivo', srgb('#1b1b1c'), 0.0, 0.88),
    'prata': material('Aro_Prata', srgb('#c4c8cd'), 1.0, 0.28),
    'grafite': material('Aro_Grafite', srgb('#3a3d42'), 0.9, 0.34),
    'dourado': material('Aro_Dourado', srgb('#c79d47'), 1.0, 0.3),
    'bronze': material('Aro_Bronze', srgb('#7a5428'), 1.0, 0.34),
    'branco': material('Aro_Branco', srgb('#e9e9e6'), 0.1, 0.32),
    'preto': material('Aro_Preto', srgb('#101112'), 0.4, 0.24),
    'polido': material('Labio_Polido', srgb('#efefef'), 1.0, 0.07),
    'disco': material('Disco_Freio_Esportivo', srgb('#6f7174'), 0.85, 0.45),
    'porca': material('Porcas_Cromo', srgb('#dedede'), 1.0, 0.14),
}


# ----------------------------------------------------------------------------- geometria
def polar(x, r, a):
    return Vector((x, r * math.cos(a), r * math.sin(a)))


def lathe(bm, profile, core, closed=False, segs=SEGS):
    """Perfil [(x, r)] girado em torno do eixo X. core=(x, r): ponto dentro do material (orienta as normais)."""
    rings = [[bm.verts.new(polar(x, r, 2 * math.pi * k / segs)) for k in range(segs)] for x, r in profile]
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else [])
    faces = []
    for a, b in pairs:
        for k in range(segs):
            k2 = (k + 1) % segs
            try:
                faces.append(bm.faces.new((a[k], a[k2], b[k2], b[k])))
            except ValueError:
                pass
    cx, cr = core
    for f in faces:
        c = f.calc_center_median()
        r = math.hypot(c.y, c.z) or 1
        ref = Vector((cx, cr * c.y / r, cr * c.z / r))
        if f.normal.dot(c - ref) < 0:
            f.normal_flip()
    return faces


def loft(bm, sections):
    """Sólido entre seções fechadas com o mesmo número de pontos (raios, pás, porcas)."""
    rings = [[bm.verts.new(p) for p in s] for s in sections]
    n = len(sections[0])
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])


def spoke(bm, stations):
    """Raio: estações [(r, ângulo, meia-largura, x_frente, x_fundo)] do cubo para o aro; seção chanfrada."""
    sections = []
    for r, a, w, xf, xb in stations:
        u = Vector((0, math.cos(a), math.sin(a)))
        t = Vector((0, -math.sin(a), math.cos(a)))
        c = min(0.006, (xf - xb) * 0.35)
        pts = [(-w, xb), (-w, xf - c), (-w * 0.55, xf), (w * 0.55, xf), (w, xf - c), (w, xb)]
        sections.append([Vector((x, 0, 0)) + u * r + t * s for s, x in pts])
    loft(bm, sections)


def bolt(bm, a, r, x0, x1, radius, sides=6):
    """Porca/parafuso no eixo X, na posição (r, ângulo)."""
    center = polar(0, r, a)
    sections = []
    for x in (x0, x1 - 0.002, x1):
        rad = radius if x < x1 - 0.001 else radius * 0.7
        sections.append([Vector((x, center.y + rad * math.cos(2 * math.pi * k / sides + 0.3),
                                 center.z + rad * math.sin(2 * math.pi * k / sides + 0.3))) for k in range(sides)])
    loft(bm, sections)


def obj(name, parent, build, mat, sharp=32):
    bm = bmesh.new()
    build(bm)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(sharp):
            e.smooth = False
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    COL.objects.link(o)
    o.parent = parent
    return o


def empty(name):
    old = bpy.data.objects.get(name)
    if old:
        for c in list(old.children_recursive):
            bpy.data.objects.remove(c, do_unlink=True)
        bpy.data.objects.remove(old, do_unlink=True)
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = 'CIRCLE'
    e.empty_display_size = 0.32
    COL.objects.link(e)
    return e


# ----------------------------------------------------------------------------- peças comuns
TIRE = [(0.084, 0.214), (0.095, 0.226), (0.101, 0.245), (0.1025, 0.268), (0.1005, 0.29), (0.095, 0.302),
        (0.084, 0.309), (0.06, 0.31), (0.047, 0.31), (0.045, 0.304), (0.036, 0.304), (0.034, 0.31),
        (-0.034, 0.31), (-0.036, 0.304), (-0.045, 0.304), (-0.047, 0.31), (-0.06, 0.31), (-0.084, 0.309),
        (-0.095, 0.302), (-0.1005, 0.29), (-0.1025, 0.268), (-0.101, 0.245), (-0.095, 0.226), (-0.084, 0.214)]
LIP = [(0.078, 0.2185), (0.088, 0.2215), (0.094, 0.2205), (0.0965, 0.215), (0.096, 0.207), (0.09, 0.2015), (0.07, 0.198)]
BARREL = [(0.07, 0.198), (0.0, 0.196), (-0.08, 0.196), (-0.088, 0.205), (-0.092, 0.214)]
RIM_CORE = (0.0, 0.212)


def tire_and_brake(e, wid):
    obj(f'{wid}_Pneu', e, lambda bm: lathe(bm, TIRE, (0.0, 0.26)), MAT['pneu'])
    # disco de freio ventilado com o "chapéu" do cubo
    obj(f'{wid}_Freio', e, lambda bm: (
        lathe(bm, [(-0.034, 0.072), (-0.034, 0.168), (-0.012, 0.168), (-0.012, 0.072)], (-0.023, 0.12), closed=True),
        lathe(bm, [(-0.012, 0.072), (0.012, 0.07), (0.012, 0.0)], (-0.03, 0.0))), MAT['disco'])


def hub(e, wid, mat, cap_mat, x_face, r_hub, x_back):
    obj(f'{wid}_Cubo', e, lambda bm: lathe(bm, [(x_back, r_hub), (x_face - 0.004, r_hub), (x_face, r_hub - 0.006),
                                                (x_face + 0.002, 0.03), (x_face + 0.002, 0.0)], (x_back, 0.0)), mat)
    obj(f'{wid}_Calota', e, lambda bm: lathe(bm, [(x_face, 0.028), (x_face + 0.008, 0.026), (x_face + 0.011, 0.016),
                                                  (x_face + 0.012, 0.0)], (x_face, 0.0), segs=32), cap_mat)


def lugs(e, wid, n, r, x0, x1, offset, mat=None):
    obj(f'{wid}_Porcas', e, lambda bm: [bolt(bm, offset + 2 * math.pi * k / n, r, x0, x1, 0.0095) for k in range(n)],
        mat or MAT['porca'])


# ----------------------------------------------------------------------------- modelos
def cinco_raios():
    wid = 'Roda_cinco_raios'
    e = empty(wid)
    tire_and_brake(e, wid)
    obj(f'{wid}_Aro', e, lambda bm: lathe(bm, LIP + BARREL[1:], RIM_CORE), MAT['prata'])

    def spokes(bm):
        for k in range(5):
            a = 2 * math.pi * k / 5
            spoke(bm, [(0.058, a, 0.024, 0.062, 0.034), (0.13, a, 0.03, 0.078, 0.05), (0.199, a, 0.04, 0.09, 0.062)])
    obj(f'{wid}_Raios', e, spokes, MAT['prata'])
    hub(e, wid, MAT['prata'], MAT['preto'], 0.062, 0.068, 0.03)
    lugs(e, wid, 5, 0.045, 0.058, 0.072, math.pi / 5)


def multirraios():
    wid = 'Roda_multirraios'
    e = empty(wid)
    tire_and_brake(e, wid)
    obj(f'{wid}_Labio', e, lambda bm: lathe(bm, LIP, RIM_CORE), MAT['polido'])
    obj(f'{wid}_Aro', e, lambda bm: lathe(bm, BARREL, RIM_CORE), MAT['dourado'])

    def spokes(bm):
        for k in range(10):
            a = 2 * math.pi * k / 10
            for twist in (0.28, -0.28):
                spoke(bm, [(0.072, a, 0.0075, 0.066, 0.052), (0.14, a + twist * 0.5, 0.008, 0.077, 0.062),
                           (0.2, a + twist, 0.009, 0.086, 0.07)])
    obj(f'{wid}_Raios', e, spokes, MAT['dourado'])
    hub(e, wid, MAT['dourado'], MAT['polido'], 0.066, 0.078, 0.04)
    # parafusos do lábio (roda bipartida)
    obj(f'{wid}_Parafusos', e, lambda bm: [bolt(bm, 2 * math.pi * k / 30, 0.209, 0.095, 0.0985, 0.0035)
                                           for k in range(30)], MAT['porca'])
    lugs(e, wid, 5, 0.05, 0.064, 0.076, 0.0)


def tala_funda():
    wid = 'Roda_tala_funda'
    e = empty(wid)
    tire_and_brake(e, wid)
    dish = [(0.078, 0.2185), (0.088, 0.2215), (0.095, 0.2195), (0.0975, 0.212), (0.0975, 0.17), (0.094, 0.163),
            (0.085, 0.159), (0.018, 0.157)]
    obj(f'{wid}_Labio', e, lambda bm: lathe(bm, dish, (0.05, 0.19)), MAT['polido'])
    obj(f'{wid}_Aro', e, lambda bm: lathe(bm, [(0.018, 0.157), (0.008, 0.165), (0.0, 0.19), (-0.08, 0.196),
                                              (-0.088, 0.205), (-0.092, 0.214)], RIM_CORE), MAT['bronze'])

    def spokes(bm):
        for k in range(8):
            a = 2 * math.pi * k / 8
            spoke(bm, [(0.052, a, 0.012, 0.03, 0.006), (0.1, a, 0.014, 0.026, 0.004), (0.158, a, 0.019, 0.022, 0.0)])
    obj(f'{wid}_Raios', e, spokes, MAT['bronze'])
    hub(e, wid, MAT['bronze'], MAT['polido'], 0.03, 0.06, 0.0)
    obj(f'{wid}_Rebites', e, lambda bm: [bolt(bm, 2 * math.pi * k / 24, 0.19, 0.0975, 0.1015, 0.0045, sides=8)
                                         for k in range(24)], MAT['porca'])
    lugs(e, wid, 4, 0.042, 0.028, 0.042, math.pi / 4)


def turbofan():
    wid = 'Roda_turbofan'
    e = empty(wid)
    tire_and_brake(e, wid)
    obj(f'{wid}_Aro', e, lambda bm: lathe(bm, LIP + BARREL[1:], RIM_CORE), MAT['branco'])
    obj(f'{wid}_Disco', e, lambda bm: lathe(bm, [(0.07, 0.2), (0.07, 0.07), (0.064, 0.066)], (0.06, 0.13)), MAT['preto'])

    def blades(bm):
        for k in range(16):
            a = 2 * math.pi * k / 16
            spoke(bm, [(0.072, a, 0.009, 0.08, 0.069), (0.135, a + 0.16, 0.013, 0.085, 0.069),
                       (0.197, a + 0.36, 0.017, 0.087, 0.069)])
    obj(f'{wid}_Pas', e, blades, MAT['branco'])
    hub(e, wid, MAT['branco'], MAT['preto'], 0.084, 0.07, 0.066)


def raios_duplos():
    wid = 'Roda_raios_duplos'
    e = empty(wid)
    tire_and_brake(e, wid)
    obj(f'{wid}_Labio', e, lambda bm: lathe(bm, LIP, RIM_CORE), MAT['polido'])
    obj(f'{wid}_Aro', e, lambda bm: lathe(bm, BARREL, RIM_CORE), MAT['grafite'])

    def spokes(bm):
        for k in range(5):
            a = 2 * math.pi * k / 5
            for side in (-1, 1):
                spoke(bm, [(0.06, a + side * 0.07, 0.01, 0.06, 0.036), (0.13, a + side * 0.13, 0.012, 0.076, 0.052),
                           (0.199, a + side * 0.2, 0.016, 0.089, 0.064)])
    obj(f'{wid}_Raios', e, spokes, MAT['grafite'])
    hub(e, wid, MAT['grafite'], MAT['polido'], 0.06, 0.07, 0.03)
    lugs(e, wid, 5, 0.046, 0.056, 0.07, math.pi / 5)


for build in (cinco_raios, multirraios, tala_funda, turbofan, raios_duplos):
    build()

# espalha as rodas no viewport só para ver: o jogo ignora a posição de cada Empty (usa só a forma,
# centralizada no cubo da roda do carro)
for i, o in enumerate(sorted((o for o in COL.objects if o.parent is None), key=lambda o: o.name)):
    o.location = (0, (i % 4) * 0.8, -(i // 4) * 0.8)
print('ok', sorted(o.name for o in COL.objects if o.parent is None))
