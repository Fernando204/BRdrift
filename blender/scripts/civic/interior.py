# Honda Civic G6 — interior (visível pelos vidros): painel com o capô dos instrumentos e o quadro de
# mostradores, volante Honda com coluna, console central (difusores, rádio, comandos de ventilação), porta-
# luvas, alavanca de câmbio, freio de mão, pedais, bancos dianteiros e traseiro com apoios de cabeça, forros
# das portas com maçanetas internas e apoios de braço, cintos, retrovisor interno, quebra-sóis, forro do
# teto, carpete e tampão traseiro. Motorista do lado esquerdo (+X).
import bpy, bmesh, math
import numpy as np
from mathutils import Matrix, Vector
D = bpy.app.driver_namespace
G = D['civic_geom']; SH = D['civic_shape']; LT = D['civic_lights']; MT = D['civic_materials']; DT = D['civic_details']
mk, place = LT['mk'], LT['place']
box, cylinder = DT['box'], DT['cylinder']
DRIVER_X = 0.375


def rbox(sx, sy, sz, bevel=0.03, seg=3):
    return box(sx, sy, sz, bevel=bevel, seg=seg)


def xf(V, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    M = Matrix.Translation(loc) @ (Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X'))
    return place(np.asarray(V) * scale, M)


def merge(parts):
    V, F, off = [], [], 0
    for v, f in parts:
        V.append(np.asarray(v)); F += [tuple(i + off for i in q) for q in f]; off += len(v)
    return np.vstack(V), F


def torus(R, r, nu=48, nv=12):
    bm = bmesh.new()
    V, F = [], []
    for i in range(nu):
        a = 2 * math.pi * i / nu
        for j in range(nv):
            b = 2 * math.pi * j / nv
            V.append(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
    for i in range(nu):
        for j in range(nv):
            a = i * nv + j; b_ = ((i + 1) % nu) * nv + j
            F.append((a, b_, ((i + 1) % nu) * nv + (j + 1) % nv, i * nv + (j + 1) % nv))
    bm.free()
    return np.array(V), F


def loft(sections):
    """Grade a partir de seções (lista de arrays (n,3) com o mesmo n)."""
    Gd = np.array(sections)
    return Gd.reshape(-1, 3), G['grid_faces'](Gd.shape[0], Gd.shape[1])


def gauge_texture(w=1024, h=384):
    """Quadro de instrumentos: velocímetro e conta-giros grandes, combustível e temperatura (riscos claros)."""
    img = np.zeros((h, w, 3)); img[:] = 0.012
    yy, xx = np.mgrid[0:h, 0:w]
    def dial(cx, cy, r, n_major, a0=225, a1=-45, red_from=None):
        d = np.hypot(xx - cx, yy - cy)
        ang = np.degrees(np.arctan2(cy - yy, xx - cx))
        ring = (np.abs(d - r) < 2.2)
        img[ring] = 0.55
        span = a0 - a1
        for k in range(n_major * 5 + 1):
            a = a0 - span * k / (n_major * 5)
            major = k % 5 == 0
            m = (np.abs(((ang - a + 180) % 360) - 180) < (1.1 if major else 0.6)) & (d > r * (0.80 if major else 0.88)) & (d < r * 0.97)
            col = 0.95
            if red_from is not None and k / (n_major * 5) >= red_from: img[m] = (0.9, 0.08, 0.05); continue
            img[m] = col
        hub = d < r * 0.07; img[hub] = 0.3
        needle = (np.abs(((ang - (a0 - span * 0.05) + 180) % 360) - 180) < 1.6) & (d < r * 0.78)
        img[needle] = (0.95, 0.35, 0.05)
    dial(w * 0.30, h * 0.52, h * 0.40, 10)                  # velocímetro
    dial(w * 0.68, h * 0.52, h * 0.40, 8, red_from=0.82)     # conta-giros
    dial(w * 0.08, h * 0.60, h * 0.20, 2, 135, 45)          # temperatura
    dial(w * 0.92, h * 0.60, h * 0.20, 2, 135, 45)          # combustível
    return img


def build(M, coll, root):
    out = {}
    plast, light_plast, fabric, carpet, metal, chrome, black = (M[k] for k in ('Plastico_Interno', 'Plastico_Interno_Claro', 'Tecido_Banco', 'Carpete', 'Metal_Interno', 'Cromado', 'Plastico_Preto'))
    interior = bpy.data.objects.get('Interior')
    if interior is None:
        interior = bpy.data.objects.new('Interior', None); coll.objects.link(interior)
    interior.parent = root

    def add(name, V, F, mat, smooth=35, parent=interior):
        return mk(name, V, F, mat, coll, parent, smooth=smooth)

    # ---- assoalho com túnel central, parede de fogo e caixa de rodas traseiras (carpete)
    xs = np.array([-0.70, -0.40, -0.16, -0.11, 0.11, 0.16, 0.40, 0.70])
    zs_floor = np.array([0.30, 0.27, 0.27, 0.40, 0.40, 0.27, 0.27, 0.30])
    ys = np.linspace(-0.78, 1.32, 22)
    secs = []
    for y in ys:
        tun = 1.0 if y < 0.55 else max(0.0, 1 - (y - 0.55) / 0.3)
        kick = np.clip((-0.55 - y) / 0.23, 0, 1)            # sobe para a parede de fogo
        zsec = zs_floor.copy(); zsec[3:5] = 0.27 + (0.40 - 0.27) * tun
        zsec = zsec + kick * 0.28
        secs.append(np.stack([xs, np.full_like(xs, y), zsec], 1))
    V, F = loft(secs)
    add('Interior_Carpete', V, [f[::-1] for f in F], carpet, smooth=30)
    # tapetes
    for sx in (1, -1):
        Vm, Fm = rbox(0.42, 0.50, 0.012, bevel=0.01)
        add('Interior_Tapete_%s' % ('E' if sx > 0 else 'D'), xf(Vm, (sx * 0.38, -0.36, 0.282)), Fm, M['Borracha'], smooth=30)

    # ---- painel: seções ao longo de x (capô dos instrumentos do lado do motorista)
    xs = np.linspace(-0.70, 0.70, 41)
    secs = []
    for x in xs:
        binn = math.exp(-((x - DRIVER_X) / 0.17) ** 4)        # 1 no capô dos instrumentos
        prof = [(-0.80, 0.900), (-0.70, 0.928), (-0.58, 0.942 + 0.045 * binn), (-0.50, 0.935 + 0.075 * binn),
                (-0.455, 0.905 + 0.085 * binn), (-0.44, 0.84), (-0.43, 0.76), (-0.46, 0.64), (-0.53, 0.56), (-0.62, 0.50)]
        edge = 1 - 0.25 * (abs(x) / 0.70) ** 6                # encolhe nas pontas (curva nas portas)
        secs.append(np.array([(x, -0.80 + (y + 0.80) * edge, z) for y, z in prof]))
    V, F = loft(secs)
    add('Dashboard', V, F, plast, smooth=40)
    # quadro de instrumentos (plano inclinado sob o capô) e moldura
    gimg = MT['image_from_array']('Civic_Instrumentos', gauge_texture())
    gm = MT['principled']('Painel_Instrumentos', (1, 1, 1), rough=0.35, color_tex=gimg, emission=(1.0, 0.55, 0.2), emit_strength=0.0)
    w, h = 0.34, 0.125
    Vg = np.array([(-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2)])
    Mg = Matrix.Translation((DRIVER_X, -0.505, 0.925)) @ Matrix.Rotation(math.radians(-18), 4, 'X') @ Matrix.Rotation(math.pi, 4, 'Z')
    cl = add('Instrumentos', place(Vg, Mg), [(0, 1, 2, 3)], gm, smooth=0)
    uvl = cl.data.uv_layers.new(name='UVMap')
    for li, uv in zip(range(4), [(0, 0), (1, 0), (1, 1), (0, 1)]): uvl.data[li].uv = uv
    Vv, Fv = rbox(0.37, 0.02, 0.15, bevel=0.012)
    add('Instrumentos_Vidro', place(Vv * [1, 0.2, 1], Matrix.Translation((DRIVER_X, -0.49, 0.93)) @ Matrix.Rotation(math.radians(-18), 4, 'X')), Fv, M['Vidro'], smooth=0)

    # ---- console central: difusores, rádio, comandos de ventilação
    Vc, Fc = rbox(0.30, 0.10, 0.30, bevel=0.015)
    add('Console_Central', xf(Vc, (0.0, -0.455, 0.735)), Fc, plast)
    parts = []
    for sx in (1, -1):                                       # difusores centrais (lâminas)
        Vf, Ff = rbox(0.11, 0.02, 0.055, bevel=0.004)
        parts.append((xf(Vf, (sx * 0.065, -0.407, 0.865)), Ff))
        for k in range(4):
            Vl, Fl = box(0.10, 0.012, 0.004)
            parts.append((xf(Vl, (sx * 0.065, -0.398, 0.846 + k * 0.012), (math.radians(20), 0, 0)), Fl))
    for sx in (1, -1):                                       # difusores laterais (redondos)
        Vr, Fr = cylinder(0.042, 0.03, 20)
        parts.append((xf(Vr, (sx * 0.63, -0.47, 0.86), (math.radians(90), 0, 0)), Fr))
    V, F = merge(parts); add('Difusores', V, F, black)
    Vr, Fr = rbox(0.18, 0.02, 0.05, bevel=0.004)
    add('Radio', xf(Vr, (0.0, -0.403, 0.78)), Fr, black)
    Vd, Fd = box(0.075, 0.004, 0.016)
    visor = MT['principled']('Visor_Radio', (0.02, 0.05, 0.04), rough=0.2, emission=(0.2, 1.0, 0.6), emit_strength=0.0)
    add('Radio_Visor', xf(Vd, (0.0, -0.392, 0.785)), Fd, visor, smooth=0)
    knobs = []
    for k, x in enumerate((-0.085, 0.0, 0.085)):
        Vk, Fk = cylinder(0.022, 0.025, 18)
        knobs.append((xf(Vk, (x, -0.398, 0.705), (math.radians(90), 0, 0)), Fk))
    V, F = merge(knobs); add('Comandos_Ventilacao', V, F, light_plast)
    # porta-luvas (passageiro) e friso
    Vp, Fp = rbox(0.42, 0.03, 0.15, bevel=0.01)
    add('Porta_Luvas', xf(Vp, (-0.38, -0.425, 0.70), (math.radians(-12), 0, 0)), Fp, light_plast)

    # ---- console entre os bancos, câmbio e freio de mão
    Vt, Ft = rbox(0.20, 0.52, 0.12, bevel=0.02)
    add('Console_Tunel', xf(Vt, (0.0, -0.10, 0.46)), Ft, plast)
    Vb, Fb = cylinder(0.05, 0.06, 16, r2=0.025)
    add('Cambio_Coifa', xf(Vb, (0.0, -0.22, 0.545)), Fb, M['Borracha'])
    Vs, Fs = cylinder(0.008, 0.17, 10)
    add('Cambio_Alavanca', xf(Vs, (0.0, -0.23, 0.62), (math.radians(-10), 0, 0)), Fs, metal)
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=0.024)
    Vk = np.array([v.co[:] for v in bm.verts]); Fk = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
    add('Cambio_Manopla', xf(Vk * [1, 1.15, 0.9], (0.0, -0.245, 0.705)), Fk, black)
    Vh, Fh = rbox(0.035, 0.24, 0.03, bevel=0.012)
    add('Freio_Mao', xf(Vh, (0.0, 0.05, 0.535), (math.radians(12), 0, 0)), Fh, black)

    # ---- pedais (embreagem, freio, acelerador) no lado do motorista
    peds = []
    for x, w_, z in ((DRIVER_X + 0.13, 0.065, 0.40), (DRIVER_X + 0.03, 0.075, 0.40), (DRIVER_X - 0.08, 0.045, 0.37)):
        Vq, Fq = rbox(w_, 0.012, 0.075, bevel=0.004)
        peds.append((xf(Vq, (x, -0.63, z), (math.radians(-35), 0, 0)), Fq))
        Vs, Fs = box(0.012, 0.012, 0.16)
        peds.append((xf(Vs, (x, -0.665, z + 0.09), (math.radians(-20), 0, 0)), Fs))
    V, F = merge(peds); add('Pedais', V, F, metal)

    # ---- volante (aro, centro com o H e 3 raios) e coluna
    sw = bpy.data.objects.get('SteeringWheel')
    if sw is None:
        sw = bpy.data.objects.new('SteeringWheel', None); coll.objects.link(sw)
    sw.parent = interior
    sw.empty_display_type = 'CIRCLE'; sw.empty_display_size = 0.2
    sw.location = (DRIVER_X, -0.385, 0.865); sw.rotation_euler = (math.radians(-62), 0, 0)   # plano do volante inclinado
    Vr_, Fr_ = torus(0.185, 0.0165, 48, 12)
    mk('SteeringWheel_Aro', Vr_, Fr_, black, coll, sw, smooth=60)
    Vc_, Fc_ = rbox(0.17, 0.13, 0.06, bevel=0.03, seg=4)
    mk('SteeringWheel_Centro', Vc_, Fc_, black, coll, sw, smooth=50)
    spokes = []
    for a in (0, 180, 270):
        Vs_, Fs_ = rbox(0.13, 0.04, 0.018, bevel=0.008)
        r = math.radians(a)
        spokes.append((xf(Vs_, (0.12 * math.cos(r), 0.12 * math.sin(r), -0.01), (0, 0, r)), Fs_))
    V, F = merge(spokes); mk('SteeringWheel_Raios', V, F, black, coll, sw, smooth=40)
    Vh_, Fh_ = LT['honda_h'](0.05, 0.003)
    mk('SteeringWheel_H', Vh_ + [0, 0, 0.03], Fh_, chrome, coll, sw, smooth=0)
    Vco, Fco = cylinder(0.035, 0.30, 16, r2=0.05)
    add('Coluna_Direcao', xf(Vco, (DRIVER_X, -0.52, 0.80), (math.radians(-62), 0, 0)), Fco, plast)
    out['SteeringWheel'] = sw

    # ---- bancos dianteiros (assento, encosto com abas laterais, apoio de cabeça) e trilhos
    def seat(name, x):
        e = bpy.data.objects.get(name)
        if e is None:
            e = bpy.data.objects.new(name, None); coll.objects.link(e)
        e.parent = interior; e.location = (x, 0.06, 0.0)
        Vs, Fs = rbox(0.48, 0.50, 0.12, bevel=0.045, seg=4)
        Vs[:, 2] += np.where(np.abs(Vs[:, 0]) > 0.18, 0.025, 0.0) * (Vs[:, 2] > 0)          # abas do assento
        mk(name + '_Assento', xf(Vs, (0, 0.0, 0.43), (math.radians(-6), 0, 0)), Fs, fabric, coll, e, smooth=45)
        Vb, Fb = rbox(0.48, 0.13, 0.62, bevel=0.05, seg=4)
        Vb[:, 1] -= np.where(np.abs(Vb[:, 0]) > 0.17, 0.035, 0.0) * (Vb[:, 1] < 0)        # abas do encosto
        mk(name + '_Encosto', xf(Vb, (0, 0.26, 0.76), (math.radians(-17), 0, 0)), Fb, fabric, coll, e, smooth=45)
        Vh, Fh = rbox(0.26, 0.10, 0.17, bevel=0.04, seg=3)
        mk(name + '_Apoio_Cabeca', xf(Vh, (0, 0.375, 1.15), (math.radians(-12), 0, 0)), Fh, fabric, coll, e, smooth=45)
        posts = []
        for sx in (1, -1):
            Vp_, Fp_ = cylinder(0.006, 0.10, 8)
            posts.append((xf(Vp_, (sx * 0.07, 0.355, 1.05), (math.radians(-12), 0, 0)), Fp_))
        V, F = merge(posts); mk(name + '_Hastes', V, F, chrome, coll, e, smooth=0)
        Vr, Fr = box(0.36, 0.48, 0.05)
        mk(name + '_Base', xf(Vr, (0, 0.0, 0.34)), Fr, metal, coll, e, smooth=0)
        return e
    seat('Seat_FL', DRIVER_X); seat('Seat_FR', -DRIVER_X)

    # ---- banco traseiro (inteiriço) com dois apoios de cabeça
    Vs, Fs = rbox(1.26, 0.52, 0.14, bevel=0.05, seg=4)
    add('Seat_Rear_Assento', xf(Vs, (0, 0.88, 0.45), (math.radians(-8), 0, 0)), Fs, fabric)
    Vb, Fb = rbox(1.26, 0.14, 0.56, bevel=0.05, seg=4)
    add('Seat_Rear_Encosto', xf(Vb, (0, 1.20, 0.76), (math.radians(-24), 0, 0)), Fb, fabric)
    for sx in (1, -1):
        Vh, Fh = rbox(0.24, 0.09, 0.13, bevel=0.035)
        add('Seat_Rear_Apoio_%s' % ('E' if sx > 0 else 'D'), xf(Vh, (sx * 0.36, 1.32, 1.09), (math.radians(-22), 0, 0)), Fh, fabric)
    # tampão traseiro (atrás do banco, sob a vigia)
    V = np.array([(-0.68, 1.30, 0.985), (0.68, 1.30, 0.985), (0.68, 1.74, 0.995), (-0.68, 1.74, 0.995)])
    add('Tampao_Traseiro', V, [(0, 1, 2, 3)], plast, smooth=0)
    # alto-falantes no tampão
    sp = []
    for sx in (1, -1):
        Vk, Fk = cylinder(0.065, 0.012, 20)
        sp.append((xf(Vk, (sx * 0.45, 1.55, 0.995)), Fk))
    V, F = merge(sp); add('Tampao_Alto_Falantes', V, F, black)

    # ---- forros das portas (por dentro das portas), apoios de braço e maçanetas internas
    dom = D['civic_domains']
    for name, y0, y1 in (('Door_F_Forro', -0.74, 0.20), ('Door_R_Forro', 0.26, 1.05)):
        ys = np.linspace(y0, y1, 14); zs = np.linspace(0.30, 0.93, 10)
        Gd = np.array([[(0.735 - 0.035 * ((z - 0.30) / 0.63) ** 2, y, z) for z in zs] for y in ys])
        V, F = Gd.reshape(-1, 3), G['grid_faces'](len(ys), len(zs))
        ob = mk(name + '_L', V, [f[::-1] for f in F], plast, coll, root, smooth=30)
        LT['mirror_pair'](ob, coll)
        Va, Fa = rbox(abs(y1 - y0) * 0.55, 0.07, 0.035, bevel=0.012)
        Va = Va[:, [1, 0, 2]] * [1, 1, 1]
        ob = mk(name + '_Apoio_L', Va + [0.69, (y0 + y1) / 2 + 0.05, 0.62], [f[::-1] for f in Fa], light_plast, coll, root, smooth=40)
        LT['mirror_pair'](ob, coll)
        Vh, Fh = rbox(0.012, 0.07, 0.025, bevel=0.005)
        ob = mk(name + '_Macaneta_L', Vh + [0.705, y0 + 0.16, 0.80], Fh, chrome, coll, root, smooth=40)
        LT['mirror_pair'](ob, coll)

    # ---- forro do teto (claro), quebra-sóis e retrovisor interno
    roof = dom['roof']
    s = np.linspace(0, 1, 24); t = np.linspace(0, 0.96, 12)
    Gd = np.array([[roof(np.array([a, b])) for b in t] for a in s]) - [0, 0, 0.035]
    Vr = Gd.reshape(-1, 3); Fr = G['grid_faces'](len(s), len(t))
    V, F = LT['mirror_join_mesh'](Vr, Fr)
    hl = MT['principled']('Forro_Teto', (0.55, 0.54, 0.52), rough=0.95)
    add('Forro_Teto', V, F, hl, smooth=40)
    for sx in (1, -1):
        Vv, Fv = rbox(0.34, 0.18, 0.02, bevel=0.008)
        add('Quebra_Sol_%s' % ('E' if sx > 0 else 'D'), xf(Vv, (sx * 0.34, -0.12, 1.30), (math.radians(-8), 0, 0)), Fv, light_plast)
    Vm, Fm = rbox(0.22, 0.025, 0.06, bevel=0.012)
    add('Retrovisor_Interno', xf(Vm, (0.0, -0.20, 1.24), (math.radians(-10), 0, 0)), Fm, black)
    Vm2, Fm2 = box(0.20, 0.004, 0.05)
    add('Retrovisor_Interno_Espelho', xf(Vm2, (0.0, -0.186, 1.24), (math.radians(-10), 0, 0)), Fm2, chrome, smooth=0)
    Vs, Fs = cylinder(0.006, 0.07, 8)
    add('Retrovisor_Interno_Haste', xf(Vs, (0.0, -0.215, 1.29)), Fs, black)

    # ---- cintos (faixa da coluna B até o banco)
    belt = MT['principled']('Cinto', (0.03, 0.03, 0.035), rough=0.8)
    for sx in (1, -1):
        P = [np.array([sx * 0.66, 0.30, 1.12]), np.array([sx * 0.52, 0.22, 0.95]), np.array([sx * 0.30, 0.18, 0.72]), np.array([sx * 0.16, 0.08, 0.48])]
        V, F = [], []
        for i, p in enumerate(P):
            V += [p + [0, -0.024, 0], p + [0, 0.024, 0]]
        F = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(len(P) - 1)]
        add('Cinto_%s' % ('E' if sx > 0 else 'D'), np.array(V), F, belt, smooth=30)
    return out
