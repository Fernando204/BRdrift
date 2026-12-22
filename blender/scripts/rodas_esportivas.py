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

# ----------------------------------------------------------------------------- segunda coleção
def ease(t):
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def arm(bm, a, r0, r1, width, front, back, turn=lambda t: 0.0, n=9, crown=0.5, chamfer=0.007):
    """Raio com perfil contínuo: width, front, back e turn são funções de t (0 no cubo, 1 no aro). `crown`: parte da
    largura que é face plana; o resto cai em dois chanfros até a lateral."""
    sections = []
    for i in range(n):
        t = i / (n - 1)
        r, w, xf, xb, an = mix(r0, r1, t), width(t), front(t), back(t), a + turn(t)
        u = Vector((0, math.cos(an), math.sin(an)))
        v = Vector((0, -math.sin(an), math.cos(an)))
        c = min(chamfer, (xf - xb) * 0.45)
        m = (1 + crown) / 2
        pts = [(-w, xb), (-w, xf - c), (-w * m, xf - c * 0.3), (-w * crown, xf), (w * crown, xf), (w * m, xf - c * 0.3), (w, xf - c), (w, xb)]
        sections.append([Vector((x, 0, 0)) + u * r + v * s for s, x in pts])
    loft(bm, sections)


def arms(count, *args, start=0.0, **kw):
    def build(bm):
        for k in range(count):
            arm(bm, start + 2 * math.pi * k / count, *args, **kw)
    return build


def flare(mid, base, tip, p=4):
    """Largura do raio: estreita no meio e aberta em curva no cubo e no aro, como numa peça fundida ou forjada."""
    return lambda t: mid + base * (1 - t) ** p + tip * t ** p


def ring_bolts(count, r, x0, x1, radius, sides=6):
    return lambda bm: [bolt(bm, 2 * math.pi * k / count, r, x0, x1, radius, sides) for k in range(count)]


def lug_seats(e, wid, n, r, x, offset, mat):
    """Rebaixo escuro em volta de cada porca (o assento cônico)."""
    def build(bm):
        for k in range(n):
            c = polar(0, r, offset + 2 * math.pi * k / n)
            ring = [[bm.verts.new(Vector((x + dx, c.y + rad * math.cos(2 * math.pi * j / 14), c.z + rad * math.sin(2 * math.pi * j / 14)))) for j in range(14)]
                    for rad, dx in ((0.0135, 0.0), (0.0125, 0.0014), (0.0, 0.0014))]
            for p, q in zip(ring, ring[1:]):
                for j in range(14):
                    f = bm.faces.new((p[j], p[(j + 1) % 14], q[(j + 1) % 14], q[j]))
                    f.normal_update()
                    if f.normal.x < 0:
                        f.normal_flip()
    obj(f'{wid}_Assentos', e, build, mat)


def rim(e, wid, profile, mat, barrel_mat=None, core=(0.03, 0.212)):
    obj(f'{wid}_Labio', e, lambda bm: lathe(bm, profile, core, segs=64), mat)
    x, r = profile[-1]
    back = [(x, r), (min(x, 0.0) - 0.004, 0.196), (-0.08, 0.196), (-0.088, 0.205), (-0.092, 0.214)]
    obj(f'{wid}_Aro', e, lambda bm: lathe(bm, back, RIM_CORE, segs=64), barrel_mat or mat)


EDGE = [(0.078, 0.2185), (0.088, 0.2215), (0.0945, 0.2205), (0.0968, 0.2155)]      # aba do aro, igual em todas


def malha():
    """Malha cruzada de peça tripla: duas famílias de 16 raios finos em espiral, lábio em degrau e porca sextavada."""
    wid = 'Roda_malha'
    e = empty(wid)
    tire_and_brake(e, wid)
    rim(e, wid, EDGE + [(0.0962, 0.2075), (0.0905, 0.2035), (0.066, 0.2015), (0.0615, 0.1975), (0.0605, 0.187), (0.054, 0.184)], MAT['polido'], MAT['prata'])
    spiral = lambda s: (lambda t: s * 0.62 * math.log(mix(0.066, 0.19, t) / 0.066))
    face = lambda t: 0.061 + 0.010 * math.sin(math.pi * min(1, t * 1.05)) - 0.004 * t
    for side, tag in ((1, 'A'), (-1, 'B')):
        obj(f'{wid}_Malha{tag}', e, arms(16, 0.066, 0.19, lambda t: 0.0036 + 0.0016 * t, face, lambda t: 0.046 + 0.006 * t,
                                         turn=spiral(side), n=9, crown=0.35, chamfer=0.005), MAT['prata'])
    hub(e, wid, MAT['prata'], MAT['dourado'], 0.063, 0.075, 0.03)
    obj(f'{wid}_PorcaCentral', e, lambda bm: bolt(bm, 0, 0, 0.066, 0.083, 0.027, 6), MAT['dourado'])
    obj(f'{wid}_Parafusos', e, ring_bolts(32, 0.1925, 0.059, 0.0645, 0.0036), MAT['dourado'])
    lug_seats(e, wid, 5, 0.052, 0.0645, 0.3, MAT['preto'])
    lugs(e, wid, 5, 0.052, 0.06, 0.071, 0.3)


def forjada():
    """Monobloco forjado de 6 raios largos, no estilo das rodas japonesas de pista."""
    wid = 'Roda_forjada'
    e = empty(wid)
    tire_and_brake(e, wid)
    rim(e, wid, EDGE + [(0.0955, 0.207), (0.089, 0.2015), (0.072, 0.198)], MAT['bronze'])
    face = lambda t: 0.05 + 0.041 * ease(t) ** 0.9
    obj(f'{wid}_Raios', e, arms(6, 0.05, 0.2025, flare(0.0165, 0.013, 0.014), face, lambda t: 0.022 + 0.045 * t, n=11, crown=0.62, chamfer=0.008), MAT['bronze'])
    # rebaixo usinado no meio de cada raio
    obj(f'{wid}_Rebaixos', e, arms(6, 0.098, 0.168, lambda t: 0.0062 * (0.55 + 0.45 * math.sin(math.pi * t)), lambda t: face(mix(0.315, 0.774, t)) + 0.0006,
                                   lambda t: 0.05, n=7, crown=0.8, chamfer=0.001), MAT['preto'])
    hub(e, wid, MAT['bronze'], MAT['preto'], 0.052, 0.07, 0.02)
    lug_seats(e, wid, 5, 0.048, 0.0525, math.pi / 5, MAT['preto'])
    lugs(e, wid, 5, 0.048, 0.05, 0.075, math.pi / 5, MAT['azul'])


def orbital():
    """Disco abaulado com 20 janelas arredondadas junto ao aro: a esportiva nacional dos anos 80 e 90."""
    wid = 'Roda_orbital'
    e = empty(wid)
    tire_and_brake(e, wid)
    rim(e, wid, EDGE + [(0.0958, 0.2085), (0.091, 0.2035), (0.086, 0.1985), (0.0835, 0.179), (0.079, 0.1765), (0.068, 0.1765)], MAT['prata'])
    dome = [(0.066, 0.128), (0.0795, 0.1285), (0.0835, 0.125), (0.0865, 0.1), (0.087, 0.075), (0.082, 0.066), (0.078, 0.062), (0.0775, 0.034)]
    obj(f'{wid}_Disco', e, lambda bm: lathe(bm, dome, (0.05, 0.09), segs=80), MAT['prata'])
    n = 20
    pitch = math.pi / n
    def bridge(t):
        r = mix(0.124, 0.181, t)
        return r * pitch * (1 - 0.62 * max(0.0, math.sin(math.pi * t)) ** 0.42)
    obj(f'{wid}_Pontes', e, arms(n, 0.124, 0.181, bridge, lambda t: 0.0832 + 0.0002 * t, lambda t: 0.066, n=11, crown=0.78, chamfer=0.004), MAT['prata'])
    hub(e, wid, MAT['prata'], MAT['preto'], 0.0775, 0.04, 0.05)
    lug_seats(e, wid, 4, 0.049, 0.0785, math.pi / 4, MAT['preto'])
    lugs(e, wid, 4, 0.049, 0.076, 0.085, math.pi / 4)


def estrela():
    """Estrela de 5 pontas num aro muito fundo: lábio polido em degrau, centro preto parafusado."""
    wid = 'Roda_estrela'
    e = empty(wid)
    tire_and_brake(e, wid)
    rim(e, wid, EDGE + [(0.0962, 0.2075), (0.09, 0.2035), (0.048, 0.2015), (0.043, 0.198), (0.041, 0.178), (0.036, 0.174), (0.004, 0.172)], MAT['polido'], MAT['preto'], core=(0.03, 0.225))
    face = lambda t: 0.034 - 0.012 * t + 0.006 * math.sin(math.pi * t)
    obj(f'{wid}_Raios', e, arms(5, 0.035, 0.176, lambda t: 0.034 - 0.02 * t ** 0.8 + 0.012 * t ** 6, face, lambda t: 0.004 - 0.006 * t, n=11, crown=0.12, chamfer=0.013), MAT['preto'])
    hub(e, wid, MAT['preto'], MAT['polido'], 0.036, 0.06, 0.0)
    obj(f'{wid}_Rebites', e, ring_bolts(30, 0.188, 0.0405, 0.0465, 0.0042), MAT['porca'])
    lug_seats(e, wid, 5, 0.046, 0.0365, math.pi / 5, MAT['polido'])
    lugs(e, wid, 5, 0.046, 0.034, 0.047, math.pi / 5)


def concava():
    """10 raios que mergulham da aba até o cubo: acabamento côncavo de verdade, sem lábio."""
    wid = 'Roda_concava'
    e = empty(wid)
    tire_and_brake(e, wid)
    rim(e, wid, EDGE + [(0.0958, 0.209), (0.0905, 0.2035), (0.074, 0.199)], MAT['grafite'])
    face = lambda t: 0.012 + 0.0835 * (0.25 * t + 0.75 * t ** 2.1)
    obj(f'{wid}_Raios', e, arms(10, 0.045, 0.207, flare(0.0088, 0.004, 0.006, 5), face, lambda t: -0.008 + 0.07 * t ** 1.5, n=13, crown=0.5, chamfer=0.006), MAT['grafite'])
    hub(e, wid, MAT['grafite'], MAT['preto'], 0.014, 0.058, -0.012)
    lug_seats(e, wid, 5, 0.043, 0.0145, math.pi / 10, MAT['preto'])
    lugs(e, wid, 5, 0.043, 0.012, 0.024, math.pi / 10)


def ypsilon():
    """5 raios em Y com a face diamantada (usinada) e os lados pretos."""
    wid = 'Roda_ypsilon'
    e = empty(wid)
    tire_and_brake(e, wid)
    rim(e, wid, EDGE + [(0.096, 0.2095)], MAT['polido'], MAT['preto'])
    obj(f'{wid}_Fundo', e, lambda bm: lathe(bm, [(0.096, 0.2095), (0.091, 0.2035), (0.07, 0.199), (0.0, 0.1965)], RIM_CORE, segs=64), MAT['preto'])
    front = lambda t: 0.056 + 0.037 * t ** 0.8
    split = 0.36
    turn = lambda s: (lambda t: s * 0.235 * (max(0.0, t - split * 0.45) / (1 - split * 0.45)) ** 1.15)
    for s, tag in ((1, 'A'), (-1, 'B')):
        obj(f'{wid}_Raios{tag}', e, arms(5, 0.045, 0.206, flare(0.0105, 0.014, 0.004, 3), front, lambda t: 0.028 + 0.036 * t, turn=turn(s), n=13, crown=0.8, chamfer=0.004), MAT['preto'])
        obj(f'{wid}_Face{tag}', e, arms(5, 0.045, 0.206, lambda t: 0.76 * flare(0.0105, 0.014, 0.004, 3)(t), lambda t: front(t) + 0.0007, lambda t: front(t) - 0.004,
                                        turn=turn(s), n=13, crown=0.9, chamfer=0.0006), MAT['diamantado'])
    hub(e, wid, MAT['preto'], MAT['preto'], 0.0555, 0.064, 0.025)
    lug_seats(e, wid, 5, 0.045, 0.056, math.pi / 5, MAT['preto'])
    lugs(e, wid, 5, 0.045, 0.053, 0.066, math.pi / 5)


def palito():
    """30 raios retos e finos, abaulados para fora."""
    wid = 'Roda_palito'
    e = empty(wid)
    tire_and_brake(e, wid)
    rim(e, wid, EDGE + [(0.096, 0.209), (0.0915, 0.2045), (0.075, 0.2), (0.07, 0.196)], MAT['polido'], MAT['prata'])
    obj(f'{wid}_Raios', e, arms(30, 0.056, 0.202, lambda t: 0.0024 + 0.0024 * t, lambda t: 0.079 + 0.009 * math.sin(math.pi * (0.15 + 0.75 * t)) - 0.003 * t,
                                lambda t: 0.052 + 0.02 * t, n=8, crown=0.4, chamfer=0.003), MAT['prata'])
    obj(f'{wid}_Anel', e, lambda bm: lathe(bm, [(0.05, 0.074), (0.0815, 0.0735), (0.0845, 0.07), (0.0845, 0.062), (0.08, 0.058), (0.06, 0.056)], (0.06, 0.065), segs=64), MAT['prata'])
    hub(e, wid, MAT['grafite'], MAT['polido'], 0.066, 0.06, 0.03)
    lugs(e, wid, 5, 0.042, 0.062, 0.076, 0.0)


def competicao():
    """Endurance: 7 raios duplos em U, vazados, e cubo de troca rápida com porca única."""
    wid = 'Roda_competicao'
    e = empty(wid)
    tire_and_brake(e, wid)
    rim(e, wid, EDGE + [(0.0955, 0.2075), (0.0885, 0.202), (0.07, 0.198)], MAT['branco'])
    n = 7
    def pair(bm):
        for k in range(n):
            a = 2 * math.pi * k / n
            for s in (1, -1):
                # os dois lados do U correm paralelos: o ângulo diminui com o raio
                arm(bm, a, 0.062, 0.2025, flare(0.0062, 0.004, 0.006, 5), lambda t: 0.052 + 0.038 * t ** 0.75, lambda t: 0.028 + 0.04 * t,
                    turn=lambda t, s=s: s * math.asin(0.0185 / mix(0.062, 0.2025, t)), n=10, crown=0.45, chamfer=0.005)
    obj(f'{wid}_Raios', e, pair, MAT['branco'])
    hub(e, wid, MAT['branco'], MAT['preto'], 0.052, 0.072, 0.02)
    obj(f'{wid}_PorcaRapida', e, lambda bm: (bolt(bm, 0, 0, 0.05, 0.074, 0.036, 6),
                                            lathe(bm, [(0.05, 0.044), (0.058, 0.044), (0.06, 0.04), (0.06, 0.02)], (0.045, 0.02), segs=40)), MAT['vermelho'])
    obj(f'{wid}_Trava', e, lambda bm: lathe(bm, [(0.072, 0.019), (0.0755, 0.018), (0.0765, 0.0)], (0.07, 0.0), segs=24), MAT['porca'])


def classica():
    """8 raios curtos e altos de magnésio fundido, com nervura, no estilo das corridas dos anos 60 e 70."""
    wid = 'Roda_classica'
    e = empty(wid)
    tire_and_brake(e, wid)
    rim(e, wid, EDGE + [(0.0958, 0.207), (0.088, 0.203), (0.058, 0.2)], MAT['polido'], MAT['magnesio'])
    face = lambda t: 0.066 - 0.012 * t ** 2 + 0.002 * math.sin(math.pi * t)
    obj(f'{wid}_Raios', e, arms(8, 0.05, 0.2015, lambda t: 0.0125 - 0.002 * math.sin(math.pi * t) + 0.02 * t ** 3, lambda t: face(t) - 0.007, lambda t: 0.026 + 0.004 * t, n=11, crown=0.7, chamfer=0.004), MAT['magnesio'])
    obj(f'{wid}_Nervuras', e, arms(8, 0.05, 0.198, lambda t: 0.0058 - 0.0012 * t, face, lambda t: 0.04, n=9, crown=0.45, chamfer=0.005), MAT['magnesio'])
    hub(e, wid, MAT['magnesio'], MAT['polido'], 0.066, 0.066, 0.02)
    lug_seats(e, wid, 4, 0.046, 0.0665, math.pi / 8, MAT['polido'])
    lugs(e, wid, 4, 0.046, 0.064, 0.077, math.pi / 8)


MAT['azul'] = material('Porcas_Azul', srgb('#1f4fae'), 1.0, 0.26)
MAT['vermelho'] = material('Porca_Vermelha', srgb('#b3161b'), 0.85, 0.28)
MAT['magnesio'] = material('Aro_Magnesio', srgb('#55565a'), 0.75, 0.52)
MAT['diamantado'] = material('Aro_Diamantado', srgb('#d9dbdd'), 1.0, 0.17)

# só faz o que ainda não existe no arquivo; para refazer um modelo, apague o Empty dele (ou ponha o id em REFAZER)
REFAZER = set(globals().get('REFAZER') or ())
for build in (cinco_raios, multirraios, tala_funda, turbofan, raios_duplos,
              malha, forjada, orbital, estrela, concava, ypsilon, palito, competicao, classica):
    if build.__name__ in REFAZER or not bpy.data.objects.get('Roda_' + build.__name__):
        build()

# espalha as rodas no viewport só para ver: o jogo ignora a posição de cada Empty (usa só a forma,
# centralizada no cubo da roda do carro)
for i, o in enumerate(sorted((o for o in COL.objects if o.parent is None), key=lambda o: o.name)):
    o.location = (0, (i % 4) * 0.8, -(i // 4) * 0.8)
print('ok', sorted(o.name for o in COL.objects if o.parent is None))
