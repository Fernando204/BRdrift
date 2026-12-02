# Honda Civic G6 — definição dos painéis (linhas de corte medidas nas fotos e nas proporções do carro).
# Tudo é desenhado na metade esquerda (x >= 0, lado do motorista) e espelhado.
import bpy, math
import numpy as np
D = bpy.app.driver_namespace
G = D['civic_geom']; SH = D['civic_shape']; B = D['civic_body']
S, us, uf, ur, Z_TOP, Z_BOT, L = SH['S'], SH['us'], SH['uf'], SH['ur'], SH['Z_TOP'], SH['Z_BOT'], SH['L']
PC, line, poly, side, arc, join_pc = B['PC'], B['line'], B['poly'], B['side'], B['arc'], B['join_pc']
band_top, band_bot = B['band_curve_top'], B['band_curve_bot']
dom_band, GridDom, panel_grid, orient_out, make, tag = B['dom_band'], B['GridDom'], B['panel_grid'], B['orient_out'], B['make'], B['tag']
GAP = B['GAP']

# ---------------------------------------------------------------- linhas de corte (y na lateral, z)
Z_DOOR = 0.272                          # borda de baixo das portas (acima da soleira)
DOOR_F = ((-0.786, Z_DOOR), (-0.756, None))        # frente da porta dianteira (embaixo, na cintura)
LINE_B = ((0.125, Z_DOOR), (0.222, None))           # traseira da porta dianteira / frente da porta traseira
DOOR_R_TOP = 1.075                       # traseira da porta traseira na cintura
ARCH_F, ARCH_R, AR, AZ = SH['AXLE_F'], SH['AXLE_R'], SH['ARCH_R'], SH['ARCH_ZC']
DOOR_ARC_R = 0.392                       # a traseira da porta traseira contorna a caixa de roda
Z_BUMPER_F = 0.588                       # topo do para-choque dianteiro (na frente)
Z_BUMPER_R = 0.692                       # topo do para-choque traseiro
HEAD_IN_X = 0.285                        # ponta de dentro do farol (x)
HEAD_OUT_Y = -1.93                       # ponta de fora do farol (y no canto)
TAIL_SPLIT_X = 0.50                      # corte da tampa no meio da lanterna
GARNISH_X = 0.285                        # meia largura da moldura da placa
TAIL_IN_X = 0.325                        # ponta de dentro da lanterna (na tampa)
TAIL_OUT_Y_BOT, TAIL_OUT_Y_TOP = 1.985, 2.035     # ponta de fora da lanterna (embaixo, em cima)
Z_TAIL_BOT, Z_TAIL_TOP, Z_TAIL_OUT_TOP = 0.735, 0.95, 0.90
Z_GARN_BOT, Z_GARN_TOP = 0.752, 0.905


def arch_angle_at_z(z, front_side, r=AR):
    a = math.degrees(math.asin(max(-1, min(1, (z - AZ) / r))))
    return 180 - a if front_side else a


def arch_y_at_z(yc, z, front_side, r=AR):
    a = math.radians(arch_angle_at_z(z, front_side, r))
    return yc + r * math.cos(a)


def door_pts():
    yf_b, yf_t = DOOR_F[0][0], DOOR_F[1][0]
    return yf_b, yf_t


def rear_door_edge():
    """Traseira da porta traseira (de baixo para cima): arco em volta da roda e reta até a cintura."""
    a0 = arch_angle_at_z(Z_DOOR, True, DOOR_ARC_R)                        # ~185°
    y_v = 1.052
    a1 = math.degrees(math.acos((y_v - ARCH_R) / DOOR_ARC_R))              # ~131°
    z1 = AZ + DOOR_ARC_R * math.sin(math.radians(a1))
    return join_pc(arc(ARCH_R, AZ, DOOR_ARC_R, a0, a1, 40), line(side(y_v, z1), (float(us(DOOR_R_TOP)), float(Z_TOP(us(DOOR_R_TOP))))))


def bumper_f_side_seam():
    """(legado) topo do para-choque na lateral — substituído por bumper_f_top."""
    return bumper_f_top(HL_U_OUT, u_arch_seam())


# ---------------------------------------------------------------- frente (contornos medidos na foto 1: cada pixel
# do contorno foi projetado de volta na superfície da faixa com a câmera reconstruída)
G_TOP_X, G_BOT_X, G_BOT_Z = 0.345, 0.29, 0.613          # grade em trapézio: meia largura em cima / embaixo, base
INTAKE_X, Z_INTAKE_BOT, Z_INTAKE_TOP = 0.59, 0.316, 0.454   # entrada de ar de baixo
Z_SEAM_SIDE = 0.607                                     # costura para-choque/para-lama: horizontal até a caixa de roda
# Farol: a ponta de dentro medida no lado esquerdo da foto dá x 0,49 e no lado direito 0,36 (o lado direito
# aparece muito de lado e herda o erro de profundidade); usamos o meio-termo, x ~0,46.
HL_U_IN, HL_U_OUT = 0.482, 1.122                        # farol: canto de baixo de dentro / de fora (u)
HL_U_TOP0, HL_U_TOP1 = 0.655, 1.00                      # trecho em que o topo do farol é a borda do capô/para-lama
HL_C = (1.086, 0.731)                                   # canto de cima, de fora (arredondado)
HL_D = (0.522, 0.683)                                   # canto de cima, de dentro (a ponta sobe em diagonal)


def z_bumper_f(u):
    """Costura de cima do para-choque dianteiro (abaixo da grade e do farol, depois na lateral)."""
    return np.interp(u, [0.0, 0.25, 0.42, 0.525, 0.65, 0.876, 1.13, 9.0], [0.585, 0.587, 0.592, 0.599, 0.602, 0.605, Z_SEAM_SIDE, Z_SEAM_SIDE])


def u_arch_seam():
    return float(us(arch_y_at_z(ARCH_F, Z_SEAM_SIDE, True)))


def bumper_f_top(u0, u1, n=40):
    u = np.linspace(u0, u1, n)
    return PC(np.stack([u, z_bumper_f(u)], 1), smooth=False)


def headlight_pts():
    """Contorno do farol esquerdo em (u, z): ponta de dentro (de baixo até HL_D), topo (HL_D até HL_C), ponta de fora."""
    zb = lambda u: float(z_bumper_f(u))
    inner = [(HL_U_IN, zb(HL_U_IN)), (0.470, 0.607), (0.464, 0.620), (0.471, 0.638), (0.485, 0.653), (0.501, 0.666), HL_D]
    top = [HL_D, (0.560, 0.704), (0.612, 0.7235)] + [(float(u), T(u)) for u in np.linspace(HL_U_TOP0, HL_U_TOP1, 10)] + [(1.045, 0.751), HL_C]
    outer = [(HL_U_OUT, zb(HL_U_OUT)), (1.138, 0.616), (1.146, 0.636), (1.140, 0.662), (1.122, 0.688), HL_C]
    return inner, top, outer


def headlight_curves():
    """(s0 ponta de dentro, s1 ponta de fora, t0 base, t1 topo) — região da lente para a malha de Coons."""
    inner, top, outer = headlight_pts()
    return PC(inner), PC(outer), bumper_f_top(HL_U_IN, HL_U_OUT), PC(top)


def z_bumper_r(u):
    """Topo do para-choque traseiro ao longo de u (lateral sobe da caixa de roda até a traseira)."""
    return float(np.interp(u, [us(1.58), us(1.80), us(1.98), us(2.10), L], [0.55, 0.638, 0.684, Z_BUMPER_R, Z_BUMPER_R]))


def bumper_r_seam(u0, u1, n=50):
    u = np.linspace(u0, u1, n)
    return PC(np.stack([u, [z_bumper_r(v) for v in u]], 1), smooth=False)


def top_line(u0, u1, d=0.0):
    return band_top(u0, u1, d)


def T(u):
    return float(Z_TOP(u))


# ---------------------------------------------------------------- domínios de cima (grades densas)
def domains():
    return dict(
        hood=GridDom(SH['hood_patch'](220, 130, 0)),
        trunk=GridDom(SH['trunk_patch'](120, 110)),
        ws=GridDom(SH['windshield_patch'](140, 120)),
        roof=GridDom(SH['roof_patch'](160, 110)),
        bl=GridDom(SH['backlight_patch'](120, 110)),
        cab=GridDom(SH['cabin_side'](300, 80)),
    )


def t_for_x(dom, s, x):
    """t (0..1) onde a grade do domínio atinge a posição lateral x na linha s."""
    g = dom.G; ns, nt = g.shape[:2]
    i = int(round(np.clip(s, 0, 1) * (ns - 1)))
    xs = g[i, :, 0]
    return float(np.interp(x, xs, np.linspace(0, 1, nt)))


def s_for_y(dom, t, y):
    g = dom.G; ns, nt = g.shape[:2]
    j = int(round(np.clip(t, 0, 1) * (nt - 1)))
    ys = g[:, j, 1]
    order = np.argsort(ys)
    return float(np.interp(y, ys[order], np.linspace(0, 1, ns)[order]))


def rect(u0, u1, z0, z1):
    """Retângulo no espaço de parâmetros: (s0, s1, t0, t1)."""
    return (line((u0, z0), (u0, z1)), line((u1, z0), (u1, z1)), line((u0, z0), (u1, z0)), line((u0, z1), (u1, z1)))


def P(dom, curves, gap=(GAP,) * 4, edges=(True,) * 4, **kw):
    Gd, flipped = orient_out(panel_grid(dom, *curves, gap=gap, **kw))
    if flipped: edges = (edges[0], edges[1], edges[3], edges[2])
    return tag(Gd, edges)


# ---------------------------------------------------------------- painéis
def build(mats, coll, root):
    M = mats; paint = M['Pintura_Carroceria']; black = M['Plastico_Preto']; tex = M['Plastico_Texturizado']
    DOM = domains(); D['civic_domains'] = DOM
    hood, trunk, ws, roof, bl, cab = DOM['hood'], DOM['trunk'], DOM['ws'], DOM['roof'], DOM['bl'], DOM['cab']
    out = {}
    def mk(name, parts, mat, mirror, **kw):
        objs = make(name, parts, mat, coll, mirror=mirror, **kw)
        for o in objs:
            if o.parent is None: o.parent = root
            out[o.name] = o
        if mirror == 'join': B['weld_center'](objs[0])
        return objs

    # --- capô (até o vinco a ~8 cm da borda do para-lama) e grade do para-brisa (torpedo)
    t_hood = lambda s: t_for_x(hood, s, 0.70 + 0.015 * s)
    s_cowl = 0.935
    hood_seam = PC([(s, t_hood(s)) for s in np.linspace(0, 1, 30)], smooth=False)
    hs = np.linspace(0, s_cowl, 30)
    mk('Hood', [P(hood, (line((0, 0), (0, t_hood(0))), line((s_cowl, 0), (s_cowl, t_hood(s_cowl))),
                         line((0, 0), (s_cowl, 0)), PC([(s, t_hood(s)) for s in hs], smooth=False)),
                 gap=(GAP, GAP, 0, GAP), edges=(True, True, False, True))], paint, 'join')
    mk('Cowl', [P(hood, (line((s_cowl, 0), (s_cowl, t_hood(s_cowl))), line((1, 0), (1, t_hood(1))),
                         line((s_cowl, 0), (1, 0)), PC([(s, t_hood(s)) for s in np.linspace(s_cowl, 1, 8)], smooth=False)),
                 gap=(GAP, 0, 0, GAP), edges=(True, False, False, True))], tex, 'join')

    # --- para-lama dianteiro: lateral (faixa) + topo (domínio do capô, de fora do vinco)
    u_ho = HL_U_OUT; u_df_b, u_df_t = float(us(DOOR_F[0][0])), float(us(DOOR_F[1][0]))
    a0 = arch_angle_at_z(Z_SEAM_SIDE, True); a1 = arch_angle_at_z(Z_DOOR, False)
    y_arch_rear_bot = arch_y_at_z(ARCH_F, Z_DOOR, False)
    fender_bottom = join_pc(arc(ARCH_F, AZ, AR, a0, a1, 60), line(side(y_arch_rear_bot, Z_DOOR), (u_df_b, Z_DOOR)))
    # frente do para-lama: costura do para-choque (da caixa de roda até o farol) + contorno de fora do farol
    _, hl_top, hl_outer = headlight_pts()
    fender_left = join_pc(bumper_f_top(HL_U_OUT, u_arch_seam()).rev(), PC(hl_outer),
                          PC([HL_C, (1.045, 0.751), (HL_U_TOP1, T(HL_U_TOP1))]))
    fender_side = P(dom_band, (fender_left, line((u_df_b, Z_DOOR), (u_df_t, T(u_df_t))), fender_bottom, top_line(HL_U_TOP1, u_df_t)),
                    gap=(GAP, GAP, GAP * 0.6, 0), edges=(True, True, True, False))
    fender_top = P(hood, (line((0, t_hood(0) + 0.004), (0, 1)), line((1, t_hood(1) + 0.004), (1, 1)),
                          PC([(s, t_hood(s) + 0.004) for s in np.linspace(0, 1, 40)], smooth=False), line((0, 1), (1, 1))),
                   gap=(GAP, GAP, GAP, 0), edges=(True, True, True, False))
    mk('Fender_F', [fender_side, fender_top], paint, 'pair')

    # --- portas
    door_fl = P(dom_band, (line((u_df_b, Z_DOOR), (u_df_t, T(u_df_t))),
                           line(side(LINE_B[0][0], Z_DOOR), (float(us(LINE_B[1][0])), T(us(LINE_B[1][0])))),
                           line((u_df_b, Z_DOOR), side(LINE_B[0][0], Z_DOOR)), top_line(u_df_t, float(us(LINE_B[1][0])))))
    u_b_b, u_b_t = float(us(LINE_B[0][0])), float(us(LINE_B[1][0]))
    rde = rear_door_edge()
    u_rd_bot = float(rde.at(0.0)[0])
    door_rl = P(dom_band, (line((u_b_b, Z_DOOR), (u_b_t, T(u_b_t))), rde,
                           line((u_b_b, Z_DOOR), (u_rd_bot, Z_DOOR)), top_line(u_b_t, float(us(DOOR_R_TOP)))))
    out['_door_front_grid'] = door_fl; out['_door_rear_grid'] = door_rl
    mk('Door_F_Panel', [door_fl], paint, 'pair')
    mk('Door_R_Panel', [door_rl], paint, 'pair')

    # --- soleira (carroceria): entre as caixas de roda, abaixo das portas
    y_fs = arch_y_at_z(ARCH_F, Z_DOOR, False); y_rs = arch_y_at_z(ARCH_R, Z_DOOR, True)
    sill = P(dom_band, (line(side(y_fs, float(Z_BOT(us(y_fs)))), side(y_fs, Z_DOOR)), line(side(y_rs, float(Z_BOT(us(y_rs)))), side(y_rs, Z_DOOR)),
                        band_bot(float(us(y_fs)), float(us(y_rs))), line(side(y_fs, Z_DOOR), side(y_rs, Z_DOOR))),
             gap=(0, 0, 0, GAP), edges=(False, False, True, True))

    # --- quarto traseiro (lateral + abaixo e acima da lanterna) + topo (domínio do porta-malas) + coluna C
    a_q0 = arch_angle_at_z(Z_DOOR, True); a_q1 = arch_angle_at_z(0.55, False)
    q_bottom = join_pc(line((u_rd_bot, Z_DOOR), side(arch_y_at_z(ARCH_R, Z_DOOR, True), Z_DOOR)), arc(ARCH_R, AZ, AR, a_q0, a_q1, 60),
                       bumper_r_seam(float(us(arch_y_at_z(ARCH_R, 0.55, False))), float(us(TAIL_OUT_Y_BOT))))
    u_to_b, u_to_t = float(us(TAIL_OUT_Y_BOT)), float(us(TAIL_OUT_Y_TOP))
    q_right = poly((u_to_b, z_bumper_r(u_to_b)), (u_to_b, Z_TAIL_BOT), (u_to_t, Z_TAIL_OUT_TOP), (u_to_t, T(u_to_t)))
    q1 = P(dom_band, (rde, q_right, q_bottom, top_line(float(us(DOOR_R_TOP)), u_to_t)),
           gap=(GAP, GAP, GAP * 0.6, 0), edges=(True, True, True, False))
    u_split = float(ur(TAIL_SPLIT_X)); u_split_top = float(ur(0.60))
    lamp_top = PC([(u_to_t, Z_TAIL_OUT_TOP), ((u_to_t + u_split) / 2, 0.935), (u_split, Z_TAIL_TOP)])
    q2 = P(dom_band, (line((u_to_b, z_bumper_r(u_to_b)), (u_to_b, Z_TAIL_BOT)), line((u_split, Z_BUMPER_R), (u_split, Z_TAIL_BOT)),
                      bumper_r_seam(u_to_b, u_split), line((u_to_b, Z_TAIL_BOT), (u_split, Z_TAIL_BOT))),
           gap=(0, GAP, GAP, GAP), edges=(False, True, True, True))
    lid_seam_face = line((u_split, Z_TAIL_TOP), (u_split_top, T(u_split_top)))
    q3 = P(dom_band, (line((u_to_t, Z_TAIL_OUT_TOP), (u_to_t, T(u_to_t))), lid_seam_face, lamp_top, top_line(u_to_t, u_split_top)),
           gap=(0, GAP, GAP, 0), edges=(False, True, True, False))
    # topo do para-lama traseiro (fora da tampa): x de 0,66 (junto da vigia) a 0,60 (borda de trás)
    t_lid = lambda s: t_for_x(trunk, s, 0.665 - 0.07 * s)
    q_top = P(trunk, (line((0, t_lid(0)), (0, 1)), line((1, t_lid(1)), (1, 1)),
                      PC([(s, t_lid(s)) for s in np.linspace(0, 1, 30)], smooth=False), line((0, 1), (1, 1))),
              gap=(0, 0, GAP, 0), edges=(False, False, True, False))

    # --- lateral da cabine: colunas, molduras e vidros (s ao longo do carro, t da cintura ao teto)
    sb = lambda y: s_for_y(cab, 0.0, y); st = lambda y: s_for_y(cab, 1.0, y)
    def cab_line(y_bot, y_top, n=12):
        return PC([(s_for_y(cab, t, y_bot + (y_top - y_bot) * t), t) for t in np.linspace(0, 1, n)], smooth=False)
    pil_a = cab_line(-0.715, -0.115)                 # vidro começa atrás da coluna A
    sail_f = cab_line(-0.60, -0.115)                 # triângulo preto do retrovisor (até t ~ 0,32)
    b_front = cab_line(0.195, 0.272); b_rear = cab_line(0.262, 0.333)
    vent = cab_line(0.905, 0.862)                   # divisor do quebra-vento traseiro
    dlo_rear = cab_line(1.032, 0.952)                # fim do vidro lateral (começo da coluna C)
    t_top = 0.955                                    # moldura de cima das portas (calha do teto acima)
    out['_cab_lines'] = dict(pil_a=pil_a, sail_f=sail_f, b_front=b_front, b_rear=b_rear, vent=vent, dlo_rear=dlo_rear, t_top=t_top)
    pillar_a = P(cab, (line((0, 0), (0, 1)), pil_a, line((0, 0), (pil_a.at(0.0)[0], 0)), line((0, 1), (pil_a.at(1.0)[0], 1))),
                 gap=(0, GAP, 0, 0), edges=(False, True, False, False))
    c_sail = P(cab, (dlo_rear, line((1, 0), (1, 1)), line((dlo_rear.at(0.0)[0], 0), (1, 0)), line((dlo_rear.at(1.0)[0], 1), (1, 1))),
               gap=(GAP, 0, 0, 0), edges=(True, False, False, False))
    roof_g = P(roof, (line((0, 0), (0, 1)), line((1, 0), (1, 1)), line((0, 0), (1, 0)), line((0, 1), (1, 1))),
               gap=(0, 0, 0, 0), edges=(False, False, False, False))
    # coluna C vista de cima: faixa pintada entre a borda do vidro traseiro e a linha da coluna
    t_bl = lambda s: t_for_x(bl, s, 0.555 + 0.075 * s)
    c_top = P(bl, (line((0, t_bl(0)), (0, 1)), line((1, t_bl(1)), (1, 1)), PC([(s, t_bl(s)) for s in np.linspace(0, 1, 30)], smooth=False), line((0, 1), (1, 1))),
              gap=(0, 0, GAP, 0), edges=(False, False, True, False))
    t_ws = lambda s: t_for_x(ws, s, 0.705 - 0.075 * s)
    a_top = P(ws, (line((0, t_ws(0)), (0, 1)), line((1, t_ws(1)), (1, 1)), PC([(s, t_ws(s)) for s in np.linspace(0, 1, 30)], smooth=False), line((0, 1), (1, 1))),
              gap=(0, 0, GAP, 0), edges=(False, False, True, False))
    mk('Body', [roof_g, pillar_a, a_top, c_sail, c_top, sill], paint, 'join', flange=True)
    out['_lid_seam_face'] = lid_seam_face
    mk('Quarter', [q1, q2, q3, q_top], paint, 'pair')

    # --- vidros e molduras
    glass_mat, frit = M['Vidro'], M['Vidro_Faixa_Preta']
    mk('Windshield', [P(ws, (line((0, 0), (0, t_ws(0))), line((1, 0), (1, t_ws(1))), line((0, 0), (1, 0)),
                             PC([(s, t_ws(s)) for s in np.linspace(0, 1, 30)], smooth=False)),
                        gap=(GAP, GAP, 0, GAP), edges=(False, False, False, False))], glass_mat, 'join', flange=False)
    mk('RearWindow', [P(bl, (line((0, 0), (0, t_bl(0))), line((1, 0), (1, t_bl(1))), line((0, 0), (1, 0)),
                             PC([(s, t_bl(s)) for s in np.linspace(0, 1, 30)], smooth=False)),
                        gap=(GAP, GAP, 0, GAP), edges=(False, False, False, False))], glass_mat, 'join', flange=False)
    build2(M, coll, root, DOM, out, mk, locals())
    return out, DOM


def build2(M, coll, root, DOM, out, mk, L0):
    paint, black, tex, rubber = M['Pintura_Carroceria'], M['Plastico_Preto'], M['Plastico_Texturizado'], M['Borracha']
    hood, trunk, ws, roof, bl, cab = DOM['hood'], DOM['trunk'], DOM['ws'], DOM['roof'], DOM['bl'], DOM['cab']
    u_ho = L0['u_ho']; t_lid = L0['t_lid']; u_split = L0['u_split']; u_split_top = L0['u_split_top']
    lines = out['_cab_lines']

    # --- para-choque dianteiro. Em cima da costura (z ~0,59): a faixa abaixo da grade e as "orelhas" entre a
    # grade e a ponta do farol, que sobem até a borda do capô. Embaixo: face acima e abaixo da entrada de ar e a
    # lateral até a caixa de roda (a costura com o para-lama é horizontal, continuando a base do farol).
    zb = lambda u: float(z_bumper_f(u))
    u_int = float(uf(INTAKE_X)); z_in0, z_in1 = Z_INTAKE_BOT, Z_INTAKE_TOP
    u_gb, u_gt = float(uf(G_BOT_X)) + GAP / 2, float(uf(G_TOP_X)) + GAP / 2
    u_as = u_arch_seam()
    hl_inner, hl_top, _ = headlight_pts()
    ear_right = PC(hl_inner + hl_top[1:3] + [(HL_U_TOP0, T(HL_U_TOP0))])          # ponta do farol até a borda do capô
    fb_low_grille = P(dom_band, (line((0, zb(0)), (0, G_BOT_Z)), line((u_gb, zb(u_gb)), (u_gb, G_BOT_Z)),
                                 bumper_f_top(0, u_gb), line((0, G_BOT_Z), (u_gb, G_BOT_Z))),
                      gap=(0, 0, GAP, GAP), edges=(False, False, True, True))
    fb_ear = P(dom_band, (poly((u_gb, zb(u_gb)), (u_gb, G_BOT_Z), (u_gt, T(u_gt))), ear_right,
                          bumper_f_top(u_gb, HL_U_IN), top_line(u_gt, HL_U_TOP0)),
               gap=(0, GAP, GAP, 0), edges=(False, True, True, False))
    fb_main = P(dom_band, (line((0, z_in1), (0, zb(0))), line((u_int, z_in1), (u_int, zb(u_int))),
                           line((0, z_in1), (u_int, z_in1)), bumper_f_top(0, u_int)),
                gap=(0, 0, GAP, GAP), edges=(False, False, True, True))
    fb_lip = P(dom_band, (line((0, float(Z_BOT(0.0))), (0, z_in0)), line((u_int, float(Z_BOT(u_int))), (u_int, z_in0)),
                          band_bot(0.0, u_int), line((0, z_in0), (u_int, z_in0))),
               gap=(0, 0, 0, GAP), edges=(False, False, True, True))
    a_bot = arch_angle_at_z(0.27, True); a_top = arch_angle_at_z(Z_SEAM_SIDE, True)
    arch_f = arc(ARCH_F, AZ, AR, a_bot, a_top, 40)
    u_ab = float(arch_f.at(0.0)[0])
    fb_side = P(dom_band, (line((u_int, float(Z_BOT(u_int))), (u_int, zb(u_int))), arch_f, band_bot(u_int, u_ab), bumper_f_top(u_int, u_as)),
                gap=(0, GAP * 0.6, 0, GAP), edges=(False, True, True, True))
    mk('FrontBumper', [fb_low_grille, fb_ear, fb_main, fb_lip, fb_side], paint, 'join')
    # (a entrada de ar — fundo recuado com paredes e travessa — fica em lights.py, junto da grade)

    # --- para-choque traseiro: da caixa de roda, contornando o canto, até o centro
    a_rb0 = arch_angle_at_z(0.30, False); a_rb1 = arch_angle_at_z(0.55, False)
    arch_r = arc(ARCH_R, AZ, AR, a_rb0, a_rb1, 40)
    u_rb0 = float(arch_r.at(0.0)[0]); u_rb1 = float(arch_r.at(1.0)[0])
    rb = P(dom_band, (arch_r, line((L, float(Z_BOT(L))), (L, Z_BUMPER_R)), band_bot(u_rb0, L), bumper_r_seam(u_rb1, L)),
           gap=(GAP * 0.6, 0, 0, GAP), edges=(True, False, True, True))
    mk('RearBumper', [rb], paint, 'join')

    # --- tampa do porta-malas: topo (domínio do porta-malas) + face traseira em volta da moldura e da lanterna
    s_deck = 0.085                                   # faixa da carroceria entre a vigia e a tampa
    lid_top = P(trunk, (line((s_deck, 0), (s_deck, t_lid(s_deck))), line((1, 0), (1, t_lid(1))), line((s_deck, 0), (1, 0)),
                        PC([(s, t_lid(s)) for s in np.linspace(s_deck, 1, 30)], smooth=False)),
                gap=(GAP, 0, 0, GAP), edges=(True, False, False, True))
    uG, uT, uS = float(ur(GARNISH_X)), float(ur(TAIL_IN_X)), u_split
    lid_up_bot = PC([(L, Z_GARN_TOP), (uG, Z_GARN_TOP), (uT, Z_TAIL_TOP), (uS, Z_TAIL_TOP)], smooth=False)
    lid_up = P(dom_band, (line((L, Z_GARN_TOP), (L, T(L))), L0['lid_seam_face'], lid_up_bot, top_line(L, u_split_top)),
               gap=(0, GAP, GAP, 0), edges=(False, True, True, False))
    lid_lo_top = PC([(L, Z_GARN_BOT), (uG, Z_GARN_BOT), (uT, Z_TAIL_BOT), (uS, Z_TAIL_BOT)], smooth=False)
    lid_lo = P(dom_band, (line((L, Z_BUMPER_R), (L, Z_GARN_BOT)), line((uS, Z_BUMPER_R), (uS, Z_TAIL_BOT)),
                          bumper_r_seam(L, uS), lid_lo_top),
               gap=(0, GAP, GAP, GAP), edges=(False, True, True, True))
    lid_mid = P(dom_band, (line((uG, Z_GARN_BOT), (uG, Z_GARN_TOP)), line((uT, Z_TAIL_BOT), (uT, Z_TAIL_TOP)),
                           line((uG, Z_GARN_BOT), (uT, Z_TAIL_BOT)), line((uG, Z_GARN_TOP), (uT, Z_TAIL_TOP))),
                gap=(GAP, GAP, 0, 0), edges=(True, True, False, False))
    mk('TrunkLid', [lid_top, lid_up, lid_lo, lid_mid], paint, 'join')
    deck = P(trunk, (line((0, 0), (0, t_lid(0))), line((s_deck, 0), (s_deck, t_lid(s_deck))), line((0, 0), (s_deck, 0)),
                     PC([(s, t_lid(s)) for s in np.linspace(0, s_deck, 6)], smooth=False)),
             gap=(0, GAP, 0, 0), edges=(False, True, False, False))
    mk('Body_Deck', [deck], paint, 'join')
    out['_lid_face'] = dict(uG=uG, uT=uT, uS=uS)

    # --- vidros laterais, coluna B, quebra-vento traseiro, molduras e borrachas da cintura
    pil_a, sail_f, b_front, b_rear, vent, dlo_rear, t_top = (lines[k] for k in ('pil_a', 'sail_f', 'b_front', 'b_rear', 'vent', 'dlo_rear', 't_top'))
    def sub(c, t0, t1, n=12):
        return PC([c.at(t) for t in np.linspace(t0, t1, n)], smooth=False)
    def tl(c, t):
        return float(c.at(t)[0])
    INSET = 0.006
    def region(c0, c1, ta, tb, inset=0.0, gap=(GAP,) * 4):
        s0 = sub(c0, ta, tb); s1 = sub(c1, ta, tb)
        t0c = line((tl(c0, ta), ta), (tl(c1, ta), ta)); t1c = line((tl(c0, tb), tb), (tl(c1, tb), tb))
        Gd, fl = orient_out(panel_grid(cab, s0, s1, t0c, t1c, gap=gap))
        if inset: Gd = Gd - G['grid_normals'](Gd) * inset
        return Gd
    glass = M['Vidro']
    fg = region(sail_f, b_front, 0.012, t_top, inset=INSET)
    rg = region(b_rear, vent, 0.012, t_top, inset=INSET)
    vg = region(vent, dlo_rear, 0.012, t_top - 0.03, inset=INSET)
    mk('Door_F_Glass', [tag(fg, (False,) * 4)], glass, 'pair', flange=False)
    mk('Door_R_Glass', [tag(rg, (False,) * 4)], glass, 'pair', flange=False)
    mk('Door_R_VentGlass', [tag(vg, (False,) * 4)], glass, 'pair', flange=False)
    sail = region(pil_a, sail_f, 0.0, 1.0, gap=(GAP, 0, 0, 0))
    mk('Mirror_Sail', [tag(sail, (True, False, True, False))], black, 'pair')
    b_pil = region(b_front, b_rear, 0.0, 1.0, gap=(0, 0, 0, 0))
    mk('Pillar_B', [tag(b_pil, (True, True, False, False))], black, 'pair')
    ffr = region(sail_f, b_front, t_top, 1.0, gap=(0, 0, 0, 0))
    rfr = region(b_rear, dlo_rear, t_top - 0.03, 1.0, gap=(0, 0, 0, 0))
    vbar = region(PC([(tl(vent, t) - 0.006, t) for t in np.linspace(0, 1, 12)], smooth=False),
                  PC([(tl(vent, t) + 0.006, t) for t in np.linspace(0, 1, 12)], smooth=False), 0.0, t_top - 0.03, gap=(0, 0, 0, 0))
    mk('Door_F_Frame', [tag(ffr, (False, False, True, False))], black, 'pair')
    mk('Door_R_Frame', [tag(rfr, (False, False, True, False)), tag(vbar, (False,) * 4)], black, 'pair')
    # borracha da cintura (por fora, um pouco saliente)
    for name, c0, c1 in (('Door_F_BeltSeal', pil_a, b_front), ('Door_R_BeltSeal', b_rear, dlo_rear)):
        sg = region(c0, c1, 0.0, 0.012, gap=(GAP, GAP, 0, 0))
        sg = sg + G['grid_normals'](sg) * 0.004
        mk(name, [tag(sg, (False, False, False, True))], rubber, 'pair')
