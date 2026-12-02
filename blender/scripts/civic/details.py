# Honda Civic G6 — detalhes externos: caixas de roda, assoalho, radiador, placas, retrovisores, maçanetas,
# frisos laterais, limpadores, antena, tampa de combustível, escapamento, emblemas, frisos do teto e
# desembaçador do vidro traseiro.
import bpy, bmesh, math
import numpy as np
from mathutils import Matrix, Vector
D = bpy.app.driver_namespace
G = D['civic_geom']; SH = D['civic_shape']; B = D['civic_body']; PN = D['civic_panels']; LT = D['civic_lights']
S, us, uf, ur, Z_TOP, Z_BOT, L = SH['S'], SH['us'], SH['uf'], SH['ur'], SH['Z_TOP'], SH['Z_BOT'], SH['L']
PC, line = B['PC'], B['line']
mk, mirror_pair, mirror_join_mesh, place, frame_matrix, band_frame = (LT[k] for k in ('mk', 'mirror_pair', 'mirror_join_mesh', 'place', 'frame_matrix', 'band_frame'))


def box(sx, sy, sz, bevel=0.0, seg=2):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co.x *= sx; v.co.y *= sy; v.co.z *= sz
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, affect='EDGES', profile=0.5)
    V = np.array([v.co[:] for v in bm.verts]); F = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
    return V, F


def cylinder(r, h, n=16, cap=True, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=h)
    V = np.array([v.co[:] for v in bm.verts]); F = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
    return V, F


def T(u):
    return float(Z_TOP(u))


def strip_along(points, normals, ups, width, proud, depth=0.006, round_=True):
    """Friso (perfil arredondado) ao longo de uma curva sobre a carroceria."""
    prof = [(-0.5, 0.0), (-0.42, 0.55), (-0.2, 0.92), (0.0, 1.0), (0.2, 0.92), (0.42, 0.55), (0.5, 0.0)] if round_ else [(-0.5, 0), (-0.5, 1), (0.5, 1), (0.5, 0)]
    V = []
    for p, n, up in zip(points, normals, ups):
        for a, h in prof:
            V.append(p + up * a * width + n * (h * proud - (1 - h) * depth * 0.0))
    k = len(prof); F = []
    for i in range(len(points) - 1):
        for j in range(k - 1):
            F.append((i * k + j, i * k + j + 1, (i + 1) * k + j + 1, (i + 1) * k + j))
    # tampas nas pontas
    F.append(tuple(range(k - 1, -1, -1))); F.append(tuple((len(points) - 1) * k + j for j in range(k)))
    return np.array(V), F


def build(M, coll, root):
    out = {}
    black, tex, chrome, rubber, paint = M['Plastico_Preto'], M['Plastico_Texturizado'], M['Cromado'], M['Borracha'], M['Pintura_Carroceria']
    AR, AZ = SH['ARCH_R'], SH['ARCH_ZC']

    # ---- caixas de roda (forração preta) — meia-cana do arco até a parede de dentro
    for tagn, yc, x_in in (('F', SH['AXLE_F'], 0.50), ('R', SH['AXLE_R'], 0.53)):
        r = AR + 0.012
        # as pontas param 1 cm acima da borda de baixo da carroceria naquela posição (não aparecem por baixo)
        def end_angle(a_from, a_to):
            for ang in np.linspace(a_from, a_to, 200):
                yy = yc + r * math.cos(math.radians(ang)); zz = AZ + r * math.sin(math.radians(ang))
                if zz >= float(Z_BOT(us(yy))) + 0.01: return ang
            return a_to
        a = np.radians(np.linspace(end_angle(200, 120), end_angle(-20, 60), 40))
        y = yc + r * np.cos(a); z = AZ + r * np.sin(a)
        xs = np.linspace(0.835, x_in, 6)
        V = np.array([(x, yy, zz) for yy, zz in zip(y, z) for x in xs])
        n = len(xs)
        F = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(len(y) - 1) for j in range(n - 1)]
        # parede de dentro (disco do arco)
        c0 = len(V); V = np.vstack([V, [(x_in, yc, AZ - 0.10)]])
        F += [(c0, i * n + n - 1, (i + 1) * n + n - 1) for i in range(len(y) - 1)]
        ob = mk('WheelWell_%s_L' % tagn, V, F, tex, coll, root, smooth=30)
        mirror_pair(ob, coll)

    # ---- assoalho (preto) e travessas: fecha o carro por baixo, sem as áreas das rodas
    zf = 0.205
    rects = [(-0.40, 0.40, -1.70, -0.92), (-0.80, 0.80, -0.92, 0.92), (-0.43, 0.43, 0.92, 1.70)]
    V, F = [], []
    for x0, x1, y0, y1 in rects:
        k = len(V); V += [(x0, y0, zf), (x1, y0, zf), (x1, y1, zf), (x0, y1, zf)]; F.append((k + 3, k + 2, k + 1, k))
    # pontas (frente e traseira): seguem o contorno da borda de baixo do para-choque, 4 cm para dentro
    for u_end, y_cut, z_end in ((float(us(-1.70)), -1.70, zf), (float(us(1.70)), 1.70, 0.285)):
        uu = np.linspace(0 if y_cut < 0 else L, u_end, 24)
        Pb = S(uu, Z_BOT(uu)); nb = np.array([band_frame(u, float(Z_BOT(u)) + 0.02)[1] for u in uu])
        Pb = Pb - nb * 0.06; Pb[:, 2] = z_end; Pb[-1, 1] = y_cut       # traseira: logo abaixo da borda do para-choque
        ring = np.vstack([Pb, (Pb * [-1, 1, 1])[::-1][:-1]])     # meia volta + espelho (sem repetir o centro)
        c = np.array([0.0, (ring[:, 1].min() + y_cut) / 2, z_end])
        k = len(V); V += [tuple(c)] + [tuple(p) for p in ring]
        m = len(ring)
        for i in range(m - 1):
            f = (k, k + 1 + i, k + 2 + i)
            F.append(f if y_cut < 0 else f[::-1])
    V = np.array(V)
    Fo = []
    for f in F:                                                 # tudo virado para baixo
        P = V[list(f)]; n = np.cross(P[1] - P[0], P[2] - P[0])
        Fo.append(f if n[2] <= 0 else f[::-1])
    mk('Underbody', V, Fo, M['Chassi'], coll, root, smooth=0)
    # radiador / painel frontal atrás da grade e dos faróis (a grade não mostra o "vazio")
    # (atrás da entrada de ar e da grade; os faróis ficam livres nos cantos)
    V = np.array([(-0.62, -1.975, 0.30), (0.62, -1.975, 0.30), (0.62, -1.975, 0.58), (-0.62, -1.975, 0.58),
                  (-0.40, -1.975, 0.58), (0.40, -1.975, 0.58), (0.40, -1.975, 0.74), (-0.40, -1.975, 0.74)])
    mk('Radiator', V, [(0, 1, 2, 3), (4, 5, 6, 7)], M['Chassi'], coll, root, smooth=0)

    # ---- placas (como nas fotos: placa preta de concessionária com o H cromado)
    # dianteira: medida na foto (0,44 x 0,112 m, de z 0,454 a 0,566, logo acima da entrada de ar), acompanhando
    # a curva do para-choque, 3-7 mm à frente dele
    po = B['panel_grid'](B['dom_band'], line((0, 0.454), (0, 0.566)), line((float(uf(0.22)), 0.454), (float(uf(0.22)), 0.566)),
                         line((0, 0.454), (float(uf(0.22)), 0.454)), line((0, 0.566), (float(uf(0.22)), 0.566)), gap=(0,) * 4, step=0.02)
    po, _ = B['orient_out'](po)
    Np = G['grid_normals'](po); front = po + Np * 0.008; ns_p, nt_p = po.shape[:2]
    rim = lambda A: np.concatenate([A[:, -1], A[-1, ::-1], A[::-1, 0]])
    Vp = [front.reshape(-1, 3)]; Fp = list(G['grid_faces'](ns_p, nt_p))
    Vw, Fw = LT['ring_mesh'](rim(front), rim(po + Np * 0.003))
    Fp += [tuple(i + ns_p * nt_p for i in f) for f in Fw]; Vp = np.vstack(Vp + [Vw])
    eye = po.reshape(-1, 3).mean(0) + Np.reshape(-1, 3).mean(0) * 0.5
    Fp = [f if np.dot(np.cross(Vp[f[1]] - Vp[f[0]], Vp[f[2]] - Vp[f[0]]), eye - Vp[list(f)].mean(0)) >= 0 else f[::-1] for f in Fp]
    Vp, Fp = mirror_join_mesh(Vp, Fp)
    pf = mk('Plate_Front', Vp, Fp, M['Placa'], coll, root, smooth=0); B['weld_center'](pf)
    Vh, Fh = LT['honda_h'](0.085, 0.004)
    p, n, right, up = band_frame(0.0, 0.510)
    mk('Plate_Front_H', place(Vh, frame_matrix(p + n * 0.0085, n, right, up)), Fh, chrome, coll, root, smooth=0)
    Vp, Fp = box(0.40, 0.13, 0.006, bevel=0.0025)
    p, n, right, up = band_frame(L, (PN['Z_GARN_BOT'] + PN['Z_GARN_TOP']) / 2)
    mk('Plate_Rear', place(Vp, frame_matrix(p + n * (0.004 - 0.019), n, right, up)), Fp, M['Placa'], coll, root, smooth=0)
    mk('Plate_Rear_H', place(Vh, frame_matrix(p + n * (0.008 - 0.019), n, right, up)), Fh, chrome, coll, root, smooth=0)

    # ---- retrovisores (carcaça preta, espelho, braço até o triângulo da porta)
    p_base = np.array([0.80, -0.615, 0.985])
    Vh_, Fh_ = box(0.19, 0.095, 0.115, bevel=0.03, seg=3)
    Vh_[:, 0] *= np.where(Vh_[:, 0] > 0, 1.0, 1.0)
    housing_c = p_base + np.array([0.115, 0.03, 0.02])
    rot = Matrix.Rotation(math.radians(-6), 4, 'Z')
    Mh = Matrix.Translation(housing_c) @ rot
    mir = mk('Mirror_L_Carcaca', place(Vh_, Mh), Fh_, black, coll, root, smooth=40)
    Vg, Fg = box(0.165, 0.004, 0.092, bevel=0.012, seg=2)
    mk('Mirror_L_Espelho', place(Vg, Matrix.Translation(housing_c + np.array([0.0, 0.049, 0.0])) @ rot), Fg, chrome, coll, root, smooth=40)
    Va, Fa = box(0.06, 0.07, 0.05, bevel=0.01)
    mk('Mirror_L_Braco', place(Va, Matrix.Translation(p_base + np.array([0.025, 0.02, 0.0]))), Fa, black, coll, root, smooth=40)
    for n_ in ('Mirror_L_Carcaca', 'Mirror_L_Espelho', 'Mirror_L_Braco'):
        mirror_pair(bpy.data.objects[n_], coll)

    # ---- maçanetas (cor da carroceria, sobre um rebaixo preto), perto da traseira de cada porta
    for name, y in (('Door_F_Handle', 0.06), ('Door_R_Handle', 0.905)):
        u = float(us(y)); z = 0.800
        p, n, right, up = band_frame(u, z)
        Mh = frame_matrix(p, n, right, up)
        Vr, Fr = box(0.115, 0.042, 0.006, bevel=0.005); Vr[:, 2] -= 0.001
        mk(name + '_Rebaixo_L', place(Vr, Mh), Fr, black, coll, root, smooth=40)
        Vh2, Fh2 = box(0.105, 0.026, 0.012, bevel=0.005)
        Vh2[:, 2] += 0.006 + 0.004 * np.cos(Vh2[:, 0] / 0.105 * math.pi)
        mk(name + '_L', place(Vh2, Mh), Fh2, paint, coll, root, smooth=40)
        mirror_pair(bpy.data.objects[name + '_Rebaixo_L'], coll); mirror_pair(bpy.data.objects[name + '_L'], coll)

    # ---- frisos laterais pretos (meio das portas)
    for name, y0, y1 in (('Door_F_Molding', -0.70, 0.105), ('Door_R_Molding', 0.25, 0.985)):
        ys = np.linspace(y0, y1, 40); zc = 0.548 + 0.006 * (ys + 0.7) / 1.7
        pts, nrm, upv = [], [], []
        for y, z in zip(ys, zc):
            p, n, right, up = band_frame(float(us(y)), float(z)); pts.append(p); nrm.append(n); upv.append(up)
        V, F = strip_along(pts, nrm, upv, 0.03, 0.010)
        ob = mk(name + '_L', V, F, black, coll, root, smooth=50)
        mirror_pair(ob, coll)

    # ---- limpadores (estacionados na base do para-brisa, apontando para o lado do passageiro)
    ws = D['civic_domains']['ws']
    for name, x0, length in (('Wiper_Motorista', 0.40, 0.56), ('Wiper_Passageiro', -0.10, 0.50)):
        s = 0.06
        pts = []
        for k in range(12):
            x = x0 - length * k / 11
            t = PN['t_for_x'](ws, s, abs(x))
            pt = ws(np.array([s, t])); pt[0] = x
            pts.append(pt)
        pts = np.array(pts)
        V, F = [], []
        for i, p in enumerate(pts):
            V += [p + [0, -0.004, 0.012], p + [0, 0.004, 0.012], p + [0, 0.004, 0.0], p + [0, -0.004, 0.0]]
        for i in range(len(pts) - 1):
            for j in range(4):
                a, b = i * 4 + j, i * 4 + (j + 1) % 4
                F.append((a, b, b + 4, a + 4))
        F.append((0, 1, 2, 3)); F.append(tuple(range(len(V) - 1, len(V) - 5, -1)))
        mk(name, np.array(V), F, black, coll, root, smooth=30)
        Vp_, Fp_ = cylinder(0.018, 0.02, 12)
        mk(name + '_Eixo', Vp_ + pts[0] + [0, -0.03, -0.005], Fp_, black, coll, root, smooth=30)

    # ---- antena: na foto 1 só aparece a base (gota preta no canto do teto, lado do motorista), sem haste
    a_top = SH['A_TOP']
    base = a_top + np.array([-0.035, 0.065, 0.004])
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=8, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co
        z = max(z, 0.0)                                       # meia gota (base plana)
        w = 1.0 - 0.45 * (y + 1) / 2                          # afina para trás
        v.co = (x * 0.016 * w, y * 0.032, z * 0.014)
    Va = np.array([v.co[:] for v in bm.verts]); Fa = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
    Mb = Matrix.Translation(base) @ Matrix.Rotation(math.radians(-6), 4, 'X')
    mk('Antenna_Base', place(Va, Mb), Fa, black, coll, root, smooth=60)

    # ---- tampa de combustível (para-lama traseiro esquerdo): painel com contorno escuro
    yc_, zc_ = 1.50, 0.835
    u_c = float(us(yc_)); p, n, right, up = band_frame(u_c, zc_)
    for name, w, h, lift, mat in (('FuelDoor_Contorno', 0.172, 0.137, 0.0004, black), ('FuelDoor', 0.162, 0.127, 0.0009, paint)):
        ring = []
        for k in range(48):
            a = 2 * math.pi * k / 48
            cx, cy = math.cos(a), math.sin(a)
            ex = 4.0
            rx = math.copysign(abs(cx) ** (2 / ex), cx) * w / 2; ry = math.copysign(abs(cy) ** (2 / ex), cy) * h / 2
            yy = yc_ - rx * 1.0; zz = zc_ + ry
            pp, nn, _, _ = band_frame(float(us(yy)), zz)
            ring.append(pp + nn * lift)
        c = np.mean(ring, 0) + n * lift
        V = np.vstack([ring, [c]]); F = [(k, (k + 1) % 48, 48) for k in range(48)]
        mk(name + '_L', V, F, mat, coll, root, smooth=60)

    # ---- escapamento (lado direito, sob o para-choque)
    # (foto 2: só a ponteira aparece, logo abaixo da borda do para-choque, quase sem passar dela)
    Ve, Fe = cylinder(0.026, 0.22, 16, cap=False)
    Me = Matrix.Translation((-0.46, 2.06, 0.255)) @ Matrix.Rotation(math.radians(90 + 4), 4, 'X')
    mk('Exhaust', place(Ve, Me), Fe, M['Escapamento'], coll, root, smooth=40)
    Vi, Fi = cylinder(0.021, 0.02, 16, cap=True)
    mk('Exhaust_Interno', place(Vi, Matrix.Translation((-0.46, 2.150, 0.248)) @ Matrix.Rotation(math.radians(94), 4, 'X')), Fi, M['Chassi'], coll, root, smooth=40)

    # ---- emblemas traseiros: H na tampa, "CIVIC" à direita, "LX" embaixo da lanterna direita
    Vh, Fh = LT['honda_h'](0.075, 0.004)
    LT['emblem_on_band']('Emblema_H_Traseiro', Vh, Fh, L, 0.968, chrome, coll, root, lift=0.002)
    # do lado direito da tampa (x < 0): o referencial é espelhado sem espelhar o texto
    def right_side(name, V, F, u, z, lift):
        p, n, _, up = band_frame(u, z)
        p = p * [-1, 1, 1]; n = n * [-1, 1, 1]; up = up * [-1, 1, 1]
        right = np.cross(up, n)
        return mk(name, place(V, frame_matrix(p + n * lift, n, right, up)), F, chrome, coll, root, smooth=0)
    Vt, Ft = LT['text_mesh']('CIVIC', 0.034, 0.003)
    right_side('Emblema_Civic', Vt, Ft, float(ur(0.47)), 0.972, 0.0015)
    Vx, Fx = LT['text_mesh']('LX', 0.032, 0.003)
    right_side('Emblema_LX', Vx, Fx, float(ur(0.42)), 0.722, 0.0015)

    # ---- frisos do teto (calha preta ao longo das laterais do teto)
    roof = D['civic_domains']['roof']
    s = np.linspace(0.02, 0.98, 50)
    pts = roof(np.stack([s, np.full_like(s, 0.992)], 1)); N = []
    for k in range(len(s)):
        a = roof(np.array([s[k], 0.97])); b = roof(np.array([s[k], 1.0]))
        side_dir = (b - a) / np.linalg.norm(b - a); N.append(side_dir)
    ups = []
    nrm = []
    for k in range(len(s)):
        tng = roof(np.array([min(s[k] + 0.01, 1), 0.992])) - roof(np.array([max(s[k] - 0.01, 0), 0.992])); tng /= np.linalg.norm(tng)
        n_ = np.cross(N[k], tng); n_ = n_ if n_[2] > 0 else -n_
        nrm.append(n_); ups.append(N[k])
    V, F = strip_along(pts, nrm, ups, 0.014, 0.004)
    mk('Roof_Molding_L', V, F, black, coll, root, smooth=50)
    mirror_pair(bpy.data.objects['Roof_Molding_L'], coll)

    # ---- desembaçador (linhas finas no vidro traseiro)
    bl = D['civic_domains']['bl']
    V, F = [], []
    for k in range(11):
        sk = 0.18 + 0.6 * k / 10
        ts = np.linspace(0, 0.82, 24)
        P = bl(np.stack([np.full_like(ts, sk), ts], 1))
        P = np.vstack([P[::-1] * [-1, 1, 1], P[1:]])
        nn = np.array([0, 0.45, 0.89]); nn /= np.linalg.norm(nn)
        base = len(V)
        for p in P: V += [p + nn * 0.0008 - np.array([0, 0, 0.0009]), p + nn * 0.0008 + np.array([0, 0, 0.0009])]
        F += [(base + 2 * i, base + 2 * i + 2, base + 2 * i + 3, base + 2 * i + 1) for i in range(len(P) - 1)]
    mk('RearWindow_Desembacador', np.array(V), F, M['Escapamento'], coll, root, smooth=0)
    return out
