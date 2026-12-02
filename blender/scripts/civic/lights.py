# Honda Civic G6 — faróis, grade, lanternas, moldura da placa e emblemas.
# Faróis e lanternas: lente com geometria própria (levemente abaulada, 3 mm para fora da carroceria),
# carcaça com fundo e paredes, refletores parabólicos cromados e lâmpadas; materiais separados por função
# (lente do farol, lente vermelha/âmbar/ré), para o jogo acender cada uma.
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, Matrix
D = bpy.app.driver_namespace
G = D['civic_geom']; SH = D['civic_shape']; B = D['civic_body']; PN = D['civic_panels']
S, us, uf, ur, Z_TOP, L = SH['S'], SH['us'], SH['uf'], SH['ur'], SH['Z_TOP'], SH['L']
PC, line, poly = B['PC'], B['line'], B['poly']
panel_grid, orient_out, dom_band = B['panel_grid'], B['orient_out'], B['dom_band']
GAP = B['GAP']


# ---------------------------------------------------------------- utilidades
def band_frame(u, z, eps=1e-3):
    p = S(u, z); du = S(u + eps, z) - S(u - eps, z); dz = S(u, z + eps) - S(u, z - eps)
    n = np.cross(dz, du); n /= np.linalg.norm(n)
    if np.dot(n, p - np.array([0, 0, 0.65])) < 0: n = -n
    up = dz / np.linalg.norm(dz)
    right = np.cross(up, n); right /= np.linalg.norm(right)
    up = np.cross(n, right)
    return p, n, right, up


def frame_matrix(p, n, right, up):
    m = Matrix(((right[0], up[0], n[0], p[0]), (right[1], up[1], n[1], p[1]), (right[2], up[2], n[2], p[2]), (0, 0, 0, 1)))
    return m


def loop_strip(A, Bv):
    """Faces entre dois contornos fechados com o mesmo número de pontos."""
    n = len(A); F = []
    for i in range(n):
        j = (i + 1) % n
        F.append((i, j, n + j, n + i))
    return np.vstack([A, Bv]), F


def boundary_loop(Gd):
    return np.concatenate([Gd[0, :], Gd[1:, -1], Gd[-1, -2::-1], Gd[-2:0:-1, 0]])


def mk(name, V, F, mat, coll, parent, smooth=35):
    old = bpy.data.objects.get(name)
    if old: bpy.data.objects.remove(old)
    ob = G['mesh_from'](name, V, F, mat, coll=coll)
    if smooth: G['set_auto_smooth'](ob, smooth)
    ob.parent = parent
    return ob


def mirror_pair(ob, coll):
    """Cria o lado direito (espelhado em X) com o nome trocando _L por _R."""
    name = ob.name[:-2] + '_R' if ob.name.endswith('_L') else ob.name + '_R'
    old = bpy.data.objects.get(name)
    if old: bpy.data.objects.remove(old)
    me = ob.data.copy(); me.name = name
    me.transform(Matrix.Scale(-1, 4, (1, 0, 0))); me.flip_normals()
    cp = bpy.data.objects.new(name, me); coll.objects.link(cp)
    par = ob.parent
    if par is not None and par.name.endswith('_L'):
        par = bpy.data.objects.get(par.name[:-2] + '_R') or par
    cp.parent = par
    return cp


def mirror_join_mesh(V, F):
    R = V.copy(); R[:, 0] *= -1; n = len(V)
    return np.vstack([V, R]), list(F) + [tuple(i + n for i in f[::-1]) for f in F]


def dish(radius, depth, nr=8, na=24):
    """Refletor parabólico (local: abre para +Z, fundo na origem)."""
    V = [(0, 0, 0)]; F = []
    for i in range(1, nr + 1):
        r = radius * i / nr
        for j in range(na):
            a = 2 * math.pi * j / na
            V.append((r * math.cos(a), r * math.sin(a), depth * (r / radius) ** 2))
    for j in range(na):
        F.append((0, 1 + j, 1 + (j + 1) % na))
    for i in range(1, nr):
        for j in range(na):
            a = 1 + (i - 1) * na + j; b = 1 + (i - 1) * na + (j + 1) % na
            F.append((a, a + na, b + na, b))
    return np.array(V, float), F


def place(V, M):
    V4 = np.hstack([V, np.ones((len(V), 1))])
    return (np.array(M) @ V4.T).T[:, :3]


def lamp(region, name, lens_mat, coll, parent, depth=0.085, proud=0.003, bulge=0.006, house_mat=None, gap=GAP, wall_mat=None, step=0.022):
    """Lente (abaulada, para fora) + carcaça (fundo recuado e paredes). Devolve (lente, carcaça, grade da lente).
    wall_mat: material das paredes (o contorno escuro em volta da lente); o fundo fica com house_mat."""
    Gd, _ = orient_out(panel_grid(dom_band, *region, gap=(gap,) * 4, step=step))
    N = G['grid_normals'](Gd)
    ns, nt = Gd.shape[:2]
    s = np.linspace(0, 1, ns)[:, None, None]; t = np.linspace(0, 1, nt)[None, :, None]
    lens = Gd + N * (proud + bulge * (np.sin(np.pi * s) * np.sin(np.pi * t)) ** 0.6)
    lens_ob = mk(name + '_Lente', lens.reshape(-1, 3), G['grid_faces'](ns, nt), lens_mat, coll, parent)
    back = Gd - N * depth
    if wall_mat is not None:                         # borracha preta fina junto da lente, parede cromada atrás
        rim = boundary_loop(Gd - N * 0.001); rim_m = boundary_loop(Gd - N * 0.014); rim_b = boundary_loop(back)
        V1, F1 = loop_strip(rim, rim_m); V2, F2 = loop_strip(rim_m, rim_b)
        Vw = np.vstack([V1, V2]); Fw = [f[::-1] for f in F1] + [tuple(i + len(V1) for i in f[::-1]) for f in F2]
        n_gasket = len(F1)
    else:
        rim = boundary_loop(Gd - N * 0.001); rim_b = boundary_loop(back)
        Vw, Fw = loop_strip(rim, rim_b)
        Fw = [f[::-1] for f in Fw]; n_gasket = 0
    nb = len(Vw)
    Vb = back.reshape(-1, 3); Fb = [tuple(i + nb for i in f[::-1]) for f in G['grid_faces'](ns, nt)]
    house_ob = mk(name + '_Carcaca', np.vstack([Vw, Vb]), Fw + Fb, house_mat, coll, parent)
    if wall_mat is not None:
        house_ob.data.materials.append(wall_mat)
        for i, poly in enumerate(house_ob.data.polygons):
            poly.material_index = 1 if i < n_gasket else 0
    return lens_ob, house_ob, Gd, N


def recess(Gd, depth, open_center=True):
    """Fundo recuado + paredes de uma abertura (grade na superfície, já orientada para fora). Sem parede no
    eixo (s=0) quando a peça é espelhada e juntada. Devolve V, F com as faces viradas para a frente da abertura."""
    N = G['grid_normals'](Gd); back = Gd - N * depth
    ns, nt = Gd.shape[:2]
    V = [back.reshape(-1, 3)]; F = list(G['grid_faces'](ns, nt))
    if open_center:
        rim = np.concatenate([Gd[:, -1], Gd[-1, ::-1], Gd[::-1, 0]]); rimb = np.concatenate([back[:, -1], back[-1, ::-1], back[::-1, 0]])
        k = len(rim); Fw = [(i, i + 1, k + i + 1, k + i) for i in range(k - 1)]
    else:
        rim = boundary_loop(Gd); rimb = boundary_loop(back); k = len(rim)
        Fw = [(i, (i + 1) % k, k + (i + 1) % k, k + i) for i in range(k)]
    nb = ns * nt
    V.append(rim); V.append(rimb); F += [tuple(i + nb for i in f) for f in Fw]
    V = np.vstack(V)
    eye = Gd.reshape(-1, 3).mean(0) + N.reshape(-1, 3).mean(0) * 0.4          # ponto à frente da abertura
    out = []
    for f in F:
        P = V[list(f)]; n = np.cross(P[1] - P[0], P[2] - P[0])
        out.append(f if np.dot(n, eye - P.mean(0)) >= 0 else f[::-1])
    return V, out


def ring_mesh(outer, inner, lift_o=0.0, lift_i=0.0, No=None, Ni=None, closed=False):
    """Faixa entre dois contornos com o mesmo número de pontos (moldura)."""
    A = outer + (No * lift_o if No is not None else 0); Bv = inner + (Ni * lift_i if Ni is not None else 0)
    k = len(A); F = [(i, i + 1, k + i + 1, k + i) for i in range(k - 1)]
    if closed: F.append((k - 1, 0, k, 2 * k - 1))
    return np.vstack([A, Bv]), F


def honda_h(width=0.11, thick=0.004, bevel=True):
    """Emblema H da Honda (moldura arredondada + H trapezoidal), plano XY virado para +Z."""
    bm = bmesh.new()
    def poly2d(pts):
        vs = [bm.verts.new((x, y, 0)) for x, y in pts]
        return bm.faces.new(vs)
    w = width; h = w * 0.82; r = w * 0.16; e = w * 0.09
    def rounded(wd, ht, rr, n=6):
        pts = []
        for cx, cy, a0 in ((wd / 2 - rr, ht / 2 - rr, 0), (-wd / 2 + rr, ht / 2 - rr, 90), (-wd / 2 + rr, -ht / 2 + rr, 180), (wd / 2 - rr, -ht / 2 + rr, 270)):
            for k in range(n + 1):
                a = math.radians(a0 + 90 * k / n); pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
        return pts
    outer = rounded(w, h, r); inner = rounded(w - 2 * e, h - 2 * e, r * 0.6)
    # anel: faces entre os dois contornos (mesmo número de pontos)
    vo = [bm.verts.new((x, y, 0)) for x, y in outer]; vi = [bm.verts.new((x, y, 0)) for x, y in inner]
    n = len(vo)
    for k in range(n):
        bm.faces.new((vo[k], vo[(k + 1) % n], vi[(k + 1) % n], vi[k]))
    # H: duas colunas que abrem para cima e a travessa
    hw, hh = (w - 2 * e) * 0.62, (h - 2 * e) * 0.86
    cw = hw * 0.26
    for sgn in (-1, 1):
        x0 = sgn * hw / 2
        poly2d([(x0 - sgn * cw * 0.85, -hh / 2), (x0, -hh / 2), (x0 + sgn * cw * 0.12, hh / 2), (x0 - sgn * cw * 1.05, hh / 2)][::sgn])
    poly2d([(-hw / 2 + cw * 0.8, -hh * 0.1), (hw / 2 - cw * 0.8, -hh * 0.1), (hw / 2 - cw * 0.75, hh * 0.12), (-hw / 2 + cw * 0.75, hh * 0.12)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.z < 0: f.normal_flip()
    ext = bmesh.ops.extrude_face_region(bm, geom=list(bm.faces))
    for v in [g for g in ext['geom'] if isinstance(g, bmesh.types.BMVert)]: v.co.z += thick
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    V = np.array([v.co[:] for v in bm.verts]); F = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return V, F


def text_mesh(txt, size, thick, font_bold=True):
    cu = bpy.data.curves.new('tmp_txt', 'FONT'); cu.body = txt; cu.size = size; cu.extrude = thick / 2
    cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
    ob = bpy.data.objects.new('tmp_txt', cu); bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    V = np.array([v.co[:] for v in me.vertices]); F = [tuple(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(ob); bpy.data.curves.remove(cu); bpy.data.meshes.remove(me)
    V[:, 2] += thick / 2
    return V, F


def emblem_on_band(name, V, F, u, z, mat, coll, parent, lift=0.002, tilt=0.0):
    p, n, right, up = band_frame(u, z)
    M = frame_matrix(p + n * lift, n, right, up)
    return mk(name, place(V, M), F, mat, coll, parent, smooth=0)


# ---------------------------------------------------------------- construção
def build(M, coll, root):
    out = {}
    paint, black, tex, chrome = M['Pintura_Carroceria'], M['Plastico_Preto'], M['Plastico_Texturizado'], M['Cromado']
    T = lambda u: float(Z_TOP(u))
    zbf = lambda u: float(PN['z_bumper_f'](u))

    # ---- faróis em gota (contorno medido na foto): ponta fina de dentro junto da grade, topo subindo até a borda
    # do capô, base reta sobre o para-choque e a ponta de fora dobrando o canto até a lateral.
    # Contorno escuro (paredes pretas), fundo cromado, refletor redondo de dentro com aro cromado e o de fora maior.
    region = PN['headlight_curves']()
    lens, house, Gd, N = lamp(region, 'Headlight_L', M['Lente_Farol'], coll, root, depth=0.10, house_mat=M['Refletor_Farol'],
                              gap=0.0075, wall_mat=black, proud=0.002, bulge=0.007, step=0.014)
    hl = []
    for uu, zz, rad, dep in ((0.615, 0.664, 0.056, 0.050), (0.905, 0.680, 0.064, 0.055)):
        p, n, right, up = band_frame(uu, zz)
        Md = frame_matrix(p - n * 0.080, n, right, up)
        Vd, Fd = dish(rad, dep, nr=10, na=32)
        k = len(hl) // 3 + 1
        hl.append(mk('Headlight_L_Refletor_%d' % k, place(Vd, Md), Fd, M['Refletor_Farol'], coll, root, smooth=60))
        bmb = bmesh.new(); bmesh.ops.create_uvsphere(bmb, u_segments=12, v_segments=8, radius=0.010)
        Vb = np.array([v.co[:] for v in bmb.verts]); Vb[:, 2] *= 1.6; Fb = [tuple(v.index for v in f.verts) for f in bmb.faces]; bmb.free()
        hl.append(mk('Headlight_L_Lampada_%d' % k, place(Vb, frame_matrix(p - n * 0.058, n, right, up)), Fb, M['Lampada'], coll, root, smooth=0))
        # aro cromado na boca do refletor (o "olho" do farol na foto) + capa da lâmpada
        a = np.linspace(0, 2 * math.pi, 41)[:-1]
        ring_o = np.stack([np.cos(a) * (rad + 0.006), np.sin(a) * (rad + 0.006), np.full_like(a, dep)], 1)
        ring_i = np.stack([np.cos(a) * rad, np.sin(a) * rad, np.full_like(a, dep)], 1)
        Vr, Fr = ring_mesh(ring_o, ring_i, closed=True)
        cap_o = np.stack([np.cos(a) * 0.013, np.sin(a) * 0.013, np.full_like(a, 0.030)], 1)
        cap_i = np.stack([np.cos(a) * 0.002, np.sin(a) * 0.002, np.full_like(a, 0.036)], 1)
        Vc, Fc = ring_mesh(cap_o, cap_i, closed=True)
        Vr = np.vstack([Vr, Vc]); Fr = Fr + [tuple(i + 80 for i in f) for f in Fc]
        hl.append(mk('Headlight_L_Aro_%d' % k, place(Vr, Md), Fr, chrome, coll, root, smooth=40))
    for o in [lens, house] + hl:
        mirror_pair(o, coll)
    out['Headlight_L_Lente'] = lens

    # ---- grade em trapézio logo abaixo da borda do capô: fundo preto recuado, moldura cromada fina em volta,
    # dois frisos horizontais e o H cromado no centro.
    u_gb, u_gt, zg = float(uf(PN['G_BOT_X'])), float(uf(PN['G_TOP_X'])), PN['G_BOT_Z']
    gr_curves = (line((0, zg), (0, T(0.0))), line((u_gb, zg), (u_gt, T(u_gt))), line((0, zg), (u_gb, zg)), B['band_curve_top'](0.0, u_gt))
    Gg, _ = orient_out(panel_grid(dom_band, *gr_curves, gap=(0, GAP, GAP, GAP), step=0.012))
    ns_g, nt_g = Gg.shape[:2]
    Vg, Fg = recess(Gg, 0.040)
    V, F = mirror_join_mesh(Vg, Fg)
    grille = mk('Grille', V, F, black, coll, root, smooth=30)
    B['weld_center'](grille)
    # moldura: faixa entre a borda da abertura e um contorno 9 mm para dentro, 2,5 mm saliente, com a borda de fora
    # descendo até a superfície (dá espessura)
    Gi, _ = orient_out(panel_grid(dom_band, *gr_curves, gap=(0, GAP + 0.018, GAP + 0.018, GAP + 0.018), ns=ns_g, nt=nt_g))
    No, Ni = G['grid_normals'](Gg), G['grid_normals'](Gi)
    rim = lambda A: np.concatenate([A[:, -1], A[-1, ::-1], A[::-1, 0]])
    o, i_, no, ni = rim(Gg), rim(Gi), rim(No), rim(Ni)
    V1, F1 = ring_mesh(o, i_, 0.0025, 0.0025, no, ni)
    V2, F2 = ring_mesh(o - no * 0.004, o, 0.0, 0.0025, no, no)
    V3, F3 = ring_mesh(i_ + ni * 0.0025, i_ - ni * 0.010)
    V = np.vstack([V1, V2, V3]); F = F1 + [tuple(k + len(V1) for k in f) for f in F2] + [tuple(k + len(V1) + len(V2) for k in f) for f in F3]
    eye = Gg.reshape(-1, 3).mean(0) + No.reshape(-1, 3).mean(0) * 0.5
    F = [f if np.dot(np.cross(V[f[1]] - V[f[0]], V[f[2]] - V[f[0]]), eye - V[list(f)].mean(0)) >= 0 else f[::-1] for f in F]
    V, F = mirror_join_mesh(V, F)
    fr = mk('Grille_Moldura', V, F, chrome, coll, root, smooth=50)
    B['weld_center'](fr)
    # frisos: acompanham a largura do trapézio na altura de cada um
    slats_V, slats_F = [], []
    z_top0 = T(0.0) - 0.012
    for k in range(2):
        zz = zg + 0.010 + (z_top0 - zg - 0.010) * (k + 1) / 3
        u_side = u_gb + (u_gt - u_gb) * (zz - zg) / (T(u_gt) - zg) - 0.012
        uu = np.linspace(0, u_side, 30)
        P0 = S(uu, zz); n0 = np.array([band_frame(u, zz)[1] for u in uu])
        P0 = P0 - n0 * 0.010; P1 = P0 - n0 * 0.014
        dz = np.array([0, 0, 0.004])
        A = np.vstack([P0 + dz, P0 - dz, P1 - dz, P1 + dz])
        n = len(uu); off = sum(len(a) for a in slats_V)
        for ring in range(4):
            r0, r1 = ring * n, ((ring + 1) % 4) * n
            slats_F += [(off + r0 + i, off + r0 + i + 1, off + r1 + i + 1, off + r1 + i) for i in range(n - 1)]
        slats_V.append(A)
    Vs, Fs = mirror_join_mesh(np.vstack(slats_V), slats_F)
    mk('Grille_Frisos', Vs, Fs, black, coll, root, smooth=30)
    Vh, Fh = honda_h(0.080, 0.006)
    emblem_on_band('Emblema_H_Dianteiro', Vh, Fh, 0.0, (zg + T(0.0)) / 2 + 0.002, chrome, coll, root, lift=0.001)

    # ---- entrada de ar do para-choque: fundo recuado 5 cm com paredes, travessa horizontal no meio
    u_int = float(uf(PN['INTAKE_X'])); zi0, zi1 = PN['Z_INTAKE_BOT'], PN['Z_INTAKE_TOP']
    Gin, _ = orient_out(panel_grid(dom_band, line((0, zi0), (0, zi1)), line((u_int, zi0), (u_int, zi1)), line((0, zi0), (u_int, zi0)),
                                   line((0, zi1), (u_int, zi1)), gap=(0, GAP, GAP, GAP), step=0.02))
    Vi, Fi = recess(Gin, 0.050)
    V, F = mirror_join_mesh(Vi, Fi)
    intake = mk('FrontBumper_Intake', V, F, tex, coll, root, smooth=30)
    B['weld_center'](intake)
    zm = (zi0 + zi1) / 2 + 0.008
    uu = np.linspace(0, u_int - 0.004, 40)
    P0 = S(uu, zm); n0 = np.array([band_frame(u, zm)[1] for u in uu])
    P0 = P0 - n0 * 0.012; P1 = P0 - n0 * 0.035
    dz = np.array([0, 0, 0.011])
    A = np.vstack([P0 + dz, P0 - dz, P1 - dz, P1 + dz]); n = len(uu); Fb_ = []
    for ring in range(4):
        r0, r1 = ring * n, ((ring + 1) % 4) * n
        Fb_ += [(r0 + i, r0 + i + 1, r1 + i + 1, r1 + i) for i in range(n - 1)]
    Vb_, Fb_ = mirror_join_mesh(A, Fb_)
    mk('FrontBumper_Intake_Travessa', Vb_, Fb_, tex, coll, root, smooth=30)

    # ---- lanternas: externa (quarto: vermelho em cima, âmbar embaixo) e interna (tampa: vermelho e ré)
    u_to_b, u_to_t = float(us(PN['TAIL_OUT_Y_BOT'])), float(us(PN['TAIL_OUT_Y_TOP']))
    u_split = float(ur(PN['TAIL_SPLIT_X'])); u_tin = float(ur(PN['TAIL_IN_X']))
    zt_b, zt_t, zt_o = PN['Z_TAIL_BOT'], PN['Z_TAIL_TOP'], PN['Z_TAIL_OUT_TOP']
    z_mid = 0.805
    # externa: duas lentes (âmbar embaixo, vermelha em cima), separadas por um friso
    top_o = PC([(u_to_t, zt_o), ((u_to_t + u_split) / 2, 0.935), (u_split, zt_t)])
    mid_o = line((float(us(PN['TAIL_OUT_Y_BOT']) + (u_to_t - u_to_b) * (z_mid - zt_b) / (zt_o - zt_b)), z_mid), (u_split, z_mid))
    u_mid_out = float(mid_o.at(0.0)[0])
    amber = (line((u_to_b, zt_b), (u_mid_out, z_mid)), line((u_split, zt_b), (u_split, z_mid)), line((u_to_b, zt_b), (u_split, zt_b)), mid_o)
    red_o = (line((u_mid_out, z_mid), (u_to_t, zt_o)), line((u_split, z_mid), (u_split, zt_t)), mid_o, top_o)
    la, ha, _, _ = lamp(amber, 'Taillight_L_Ambar', M['Lente_Ambar'], coll, root, depth=0.07, house_mat=M['Refletor_Lanterna'], bulge=0.004)
    lr, hr, _, _ = lamp(red_o, 'Taillight_L_Vermelha', M['Lente_Vermelha'], coll, root, depth=0.07, house_mat=M['Refletor_Lanterna'], bulge=0.004)
    # interna (na tampa)
    z_mid_i = 0.80
    red_i = (line((u_tin, z_mid_i), (u_tin, zt_t - 0.012)), line((u_split, z_mid_i), (u_split, zt_t)),
             line((u_tin, z_mid_i), (u_split, z_mid_i)), line((u_tin, zt_t - 0.012), (u_split, zt_t)))
    rev_i = (line((u_tin, zt_b + 0.008), (u_tin, z_mid_i)), line((u_split, zt_b), (u_split, z_mid_i)),
             line((u_tin, zt_b + 0.008), (u_split, zt_b)), line((u_tin, z_mid_i), (u_split, z_mid_i)))
    li, hi, _, _ = lamp(red_i, 'Taillight_L_Interna', M['Lente_Vermelha'], coll, root, depth=0.06, house_mat=M['Refletor_Lanterna'], bulge=0.004)
    lrv, hrv, _, _ = lamp(rev_i, 'Taillight_L_Re', M['Lente_Re_Branca'], coll, root, depth=0.06, house_mat=M['Refletor_Lanterna'], bulge=0.004)
    for o in (la, ha, lr, hr, li, hi, lrv, hrv):
        mirror_pair(o, coll)

    # ---- moldura da placa (tampa): fundo preto recuado, placa preta com o H cromado, como nas fotos
    uG = float(ur(PN['GARNISH_X'])); zg0, zg1 = PN['Z_GARN_BOT'], PN['Z_GARN_TOP']
    gr = (line((L, zg0), (L, zg1)), line((uG, zg0), (uG, zg1)), line((L, zg0), (uG, zg0)), line((L, zg1), (uG, zg1)))
    Gg, _ = orient_out(panel_grid(dom_band, *gr, gap=(0, GAP, GAP, GAP), step=0.02))
    Ng = G['grid_normals'](Gg); back = Gg - Ng * 0.022
    rim = np.concatenate([Gg[:, 0], Gg[-1, :], Gg[::-1, -1]]); rimb = np.concatenate([back[:, 0], back[-1, :], back[::-1, -1]])
    k = len(rim); Vw = np.vstack([rim, rimb]); Fw = [(i + 1, i, k + i, k + i + 1) for i in range(k - 1)]
    V = np.vstack([back.reshape(-1, 3), Vw]); nb = back.shape[0] * back.shape[1]
    F = [f for f in G['grid_faces'](*back.shape[:2])] + [tuple(i + nb for i in f) for f in Fw]
    V, F = mirror_join_mesh(V, F)
    garn = mk('Garnish_Placa', V, F, M['Plastico_Preto'], coll, root, smooth=30)
    B['weld_center'](garn)
    out['garnish'] = garn
    return out
