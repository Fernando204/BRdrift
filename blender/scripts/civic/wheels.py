# Honda Civic G6 — rodas e pneus: pneu 185/65 R14 (perfil revolucionado com sulcos e banda de rodagem),
# roda de aço 14" e a calota da versão LX das fotos (7 fendas curvas, centro com 4 parafusos e o H).
# Cada roda é um Empty no centro do eixo ("Wheel_FL"...) com o pneu, a roda e a calota como filhos: gira em
# volta do X local (o eixo) — como os outros carros do jogo.
import bpy, bmesh, math
import numpy as np
from mathutils import Matrix
D = bpy.app.driver_namespace
G = D['civic_geom']; SH = D['civic_shape']; LT = D['civic_lights']; MT = D['civic_materials']
mk = LT['mk']

R_TIRE = SH['TIRE_R']                  # 0,298
R_RIM = 14 * 0.0254 / 2               # 0,1778 (assento do talão)
W_TIRE = 0.185
SEG = 72
HC_BASE, HC_DOME = 0.080, 0.024        # calota: posição axial da borda e altura do domo (centro ~ rente ao flanco do pneu)


def revolve(profile, seg=SEG, uv_v=None, close_ends=False):
    """Revoluciona um perfil [(x_axial, r)] em volta do eixo X. Devolve V, F, UV por vértice (ângulo, comprimento)."""
    prof = np.asarray(profile, float); n = len(prof)
    V, F, UV = [], [], []
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))]); L /= max(L[-1], 1e-9)
    for i in range(seg + 1):
        a = 2 * math.pi * i / seg
        for j, (x, r) in enumerate(prof):
            V.append((x, r * math.cos(a), r * math.sin(a))); UV.append((i / seg, L[j]))
    for i in range(seg):
        for j in range(n - 1):
            a0 = i * n + j; b0 = (i + 1) * n + j
            F.append((a0, a0 + 1, b0 + 1, b0))
    return np.array(V), F, np.array(UV)


def set_uv(ob, UV):
    me = ob.data
    uvl = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices:
            uvl.data[li].uv = UV[me.loops[li].vertex_index]


def tread_normal_np(w=1024, h=128):
    x = np.linspace(0, 1, w, endpoint=False); y = np.linspace(0, 1, h, endpoint=False)
    X, Y = np.meshgrid(x, y)
    blocks = 72
    phase = (X * blocks + 0.35 * np.abs(Y - 0.5) * 2) % 1.0
    band = (np.abs(Y - 0.5) < 0.215).astype(float)          # só na banda de rodagem (não nos flancos)
    lateral = np.clip(1 - np.abs(phase - 0.08) / 0.08, 0, 1) * band
    sipe = np.clip(1 - np.abs(((X * blocks * 2 + Y * 0.8) % 1.0) - 0.025) / 0.025, 0, 1) * (np.abs(Y - 0.5) < 0.17)
    hm = 1.0 - 0.9 * lateral - 0.35 * sipe
    return MT['height_to_normal'](hm, 3.0)


def tire_mesh():
    hw = W_TIRE / 2
    # perfil (x axial, raio): talão de dentro → flanco → ombro → banda (3 sulcos) → ombro → flanco → talão de fora
    sw = [(-0.080, R_RIM), (-0.086, R_RIM + 0.012), (-0.0925, 0.215), (-0.093, 0.245), (-0.089, 0.270), (-0.080, 0.287), (-0.068, 0.2955)]
    tread = []
    xs = np.linspace(-0.066, 0.066, 23)
    for x in xs:
        g = min(abs(x - c) for c in (-0.036, 0.0, 0.036))
        r = R_TIRE - (0.007 if g < 0.0045 else 0.0)
        tread.append((x, r))
    prof = sw + tread + [(-x, r) for x, r in sw[::-1]]
    return revolve(prof)


def rim_mesh():
    """Roda de aço: aba de fora, tala e disco (escuro; só aparece pela borda e pelas fendas da calota)."""
    prof = [(0.088, 0.168), (0.090, 0.186), (0.081, 0.192), (0.074, 0.182), (0.050, 0.172), (-0.060, 0.172), (-0.074, 0.182),
            (-0.081, 0.192), (-0.088, 0.186)]
    V1, F1, _ = revolve(prof, 64)
    disc = [(0.042, 0.0), (0.044, 0.06), (0.048, 0.11), (0.056, 0.168)]           # face de montagem (ET ~45 mm)
    V2, F2, _ = revolve(disc, 64)
    F2 = [tuple(i + len(V1) for i in f[::-1]) for f in F2]
    return np.vstack([V1, V2]), F1 + F2


def hubcap_mesh(n_slots=7, r_out=0.188):
    """Calota (abre para +X): domo raso, anel de fora inteiro, 7 raios curvos entre fendas em lâmina
    (fina por dentro, larga e arredondada por fora), centro com os 4 parafusos."""
    def zprof(r):                                   # posição axial (para fora): presa na aba da roda, domo de 4 cm
        return HC_BASE + HC_DOME * (1 - (r / r_out) ** 2) ** 0.55 + 0.006 * np.exp(-((r - 0.177) / 0.006) ** 2)
    r_in, r_s0, r_s1 = 0.074, 0.082, 0.163
    swirl = math.radians(38)                        # quanto a fenda gira de dentro para fora
    def slot_edges(k, r):
        c = 2 * math.pi * k / n_slots + swirl * (r - r_s0) / (r_s1 - r_s0)
        f = float(np.clip((r - r_s0) / (r_s1 - r_s0), 0, 1))
        half = math.radians(1.2) + math.radians(12.5) * f ** 0.8
        if f > 0.8: half *= math.sqrt(max(0.0, 1 - ((f - 0.8) / 0.2) ** 2))      # ponta de fora arredondada
        if f < 0.08: half *= f / 0.08                                         # ponta de dentro fina
        return c - half, c + half
    V, F = [], []
    def add_grid(P):
        base = len(V); ns, nt = P.shape[:2]
        V.extend(P.reshape(-1, 3).tolist())
        for i in range(ns - 1):
            for j in range(nt - 1):
                F.append((base + i * nt + j, base + (i + 1) * nt + j, base + (i + 1) * nt + j + 1, base + i * nt + j + 1))
    def pt(r, a):
        return (zprof(r), r * math.cos(a), r * math.sin(a))
    # centro e anel externo (inteiros)
    for ra, rb, nr in ((0.0005, r_s0, 10), (r_s1, r_out, 6)):
        rs = np.linspace(ra, rb, nr); As = np.linspace(0, 2 * math.pi, 113)
        add_grid(np.array([[pt(r, a) for a in As] for r in rs]))
    # raios entre as fendas
    rs = np.linspace(r_s0, r_s1, 14)
    for k in range(n_slots):
        rows = []
        for r in rs:
            a0 = slot_edges(k, r)[1]; a1 = slot_edges(k + 1, r)[0] + (2 * math.pi if k + 1 == n_slots else 0)
            if k + 1 == n_slots: a1 = slot_edges(0, r)[0] + 2 * math.pi
            rows.append([pt(r, a) for a in np.linspace(a0, a1, 10)])
        add_grid(np.array(rows))
        # parede da fenda (dá espessura à borda)
        for side in (0, 1):
            e = np.array([pt(r, slot_edges(k, r)[side]) for r in rs])
            inner = e - np.array([0.012, 0, 0])
            base = len(V); V.extend(e.tolist()); V.extend(inner.tolist()); m = len(rs)
            for i in range(m - 1):
                q = (base + i, base + i + 1, base + m + i + 1, base + m + i)
                F.append(q if side else q[::-1])
    # aba de trás (a calota vira para dentro na borda)
    As = np.linspace(0, 2 * math.pi, 113)
    lip = np.array([[pt(r_out, a), (zprof(r_out) - 0.014, r_out * 0.985 * math.cos(a), r_out * 0.985 * math.sin(a))] for a in As])
    add_grid(lip.transpose(1, 0, 2))
    return np.array(V), F


def build(M, coll, root):
    out = {}
    V_t, F_t, UV_t = tire_mesh()
    tn = MT['image_from_array']('Civic_Pneu_Normal', tread_normal_np())
    tire_mat = MT['principled']('Pneu', (0.028, 0.028, 0.03), rough=0.88, normal_tex=tn, normal_strength=1.0)
    V_r, F_r = rim_mesh()
    V_h, F_h = hubcap_mesh()
    # parafusos (4) e o H no centro
    nuts = []
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.0095, radius2=0.0095, depth=0.014)
        Vn = np.array([v.co[:] for v in bm.verts]); Fn = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
        Vn = Vn[:, [2, 0, 1]]                                # eixo da porca em X
        Vn += [HC_BASE + HC_DOME * 0.99 - 0.0035, 0.030 * math.cos(a), 0.030 * math.sin(a)]
        nuts.append((Vn, Fn))
    Vh_, Fh_ = LT['honda_h'](0.026, 0.002)
    Vh_ = Vh_[:, [2, 0, 1]] + [HC_BASE + HC_DOME + 0.0005, 0, 0]  # H virado para +X
    for name, x, y in (('FL', SH['TRACK_F'] / 2, SH['AXLE_F']), ('FR', -SH['TRACK_F'] / 2, SH['AXLE_F']),
                       ('RL', SH['TRACK_R'] / 2, SH['AXLE_R']), ('RR', -SH['TRACK_R'] / 2, SH['AXLE_R'])):
        e = bpy.data.objects.get('Wheel_' + name)
        if e is None:
            e = bpy.data.objects.new('Wheel_' + name, None); coll.objects.link(e)
        e.empty_display_type = 'CIRCLE'; e.empty_display_size = 0.3
        e.parent = root; e.location = (x, y, R_TIRE)
        e.rotation_euler = (0, 0, 0 if x > 0 else math.pi)  # lado direito: girado 180° (mesma calota vista de fora)
        t = mk('Tire_' + name, V_t, F_t, tire_mat, coll, e, smooth=50); set_uv(t, UV_t)
        mk('Rim_' + name, V_r, F_r, M['Aco_Roda'], coll, e, smooth=45)
        mk('Hubcap_' + name, V_h, F_h, M['Calota'], coll, e, smooth=40)
        Vn = np.vstack([n[0] for n in nuts]); Fn = []
        off = 0
        for v, f in nuts: Fn += [tuple(i + off for i in q) for q in f]; off += len(v)
        mk('Hubcap_' + name + '_Porcas', Vn, Fn, M['Aco_Roda'], coll, e, smooth=30)
        mk('Hubcap_' + name + '_H', Vh_, Fh_, M['Cromado'], coll, e, smooth=0)
        out['Wheel_' + name] = e
    return out
