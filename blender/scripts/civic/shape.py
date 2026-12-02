# Honda Civic G6 sedan (1996–2000, EK/EJ): forma da carroceria como funções contínuas.
#
# Medidas do carro real (LX/EX, mercado brasileiro): comprimento 4,45 m, largura 1,695 m, altura 1,385 m,
# entre-eixos 2,62 m, bitola 1,475/1,470 m, pneus 185/65 R14 (raio 0,298 m).
#
# A carroceria é montada a partir de:
#  - a FAIXA: superfície que contorna o carro em planta, do centro do para-choque dianteiro ao centro do
#    traseiro, do fundo (z_bot) até a "linha de ombro" (z_top: borda do capô/faróis na frente, cintura
#    nas laterais, borda da tampa atrás). Ponto: S(u, z) = P(u) + n(u)·off(u, z) na altura z, com P o
#    contorno em planta (superelipse nas pontas), n a normal em planta e off o perfil vertical (recuo do
#    para-choque, "tumblehome" da lateral) misturado entre perfis-chave ao longo de u;
#  - patches de Coons apoiados na borda de cima da faixa: capô (com o topo dos para-lamas), porta-malas,
#    para-brisa, teto, vigia e as laterais da cabine (vidros e colunas).
# Os painéis (portas, para-lamas, para-choques...) são sub-patches desses domínios (ver body.py).
import numpy as np
D = __import__('bpy').app.driver_namespace
G = D['civic_geom']
Pchip, curve, coons = G['Pchip'], G['curve'], G['coons']

# ---------------------------------------------------------------- medidas gerais
WHEELBASE = 2.62
AXLE_F, AXLE_R = -1.31, 1.31
TIRE_R = 0.298
TRACK_F, TRACK_R = 1.475, 1.470
HALF_W = 0.8475
Y_FRONT, Y_REAR = -2.205, 2.245            # pontas dos para-choques (balanços 0,895 / 0,935)
ARCH_R = 0.365                             # raio do recorte do para-lama
ARCH_ZC = 0.305                            # centro do arco (eixo + um pouco)
ROOF_Z = 1.40

# ---------------------------------------------------------------- contorno em planta
def _quadrant(yc, a, b, p, sign, n=700):
    th = np.linspace(0, np.pi / 2, n)
    x = a * np.sin(th) ** (2 / p)
    y = yc + sign * b * np.cos(th) ** (2 / p)
    return np.stack([x, y], 1)

YF0, YR0 = -1.70, 1.75
_front = _quadrant(YF0, HALF_W, YF0 - Y_FRONT, 3.2, -1)            # do centro da frente até a lateral
_side_y = np.linspace(YF0, YR0, 900)[1:-1]
_side = np.stack([HALF_W - 0.004 * ((_side_y - 0.05) / 1.75) ** 2, _side_y], 1)
_rear = _quadrant(YR0, HALF_W, Y_REAR - YR0, 3.0, +1)[::-1]         # da lateral até o centro de trás
PLAN = np.vstack([_front, _side, _rear])
_seg = np.linalg.norm(np.diff(PLAN, axis=0), axis=1)
U = np.concatenate([[0], np.cumsum(_seg)])
L = float(U[-1])
_tan = np.gradient(PLAN, U, axis=0)
_tan /= np.linalg.norm(_tan, axis=1, keepdims=True)
NORM = np.stack([_tan[:, 1], -_tan[:, 0]], 1)     # para fora


def plan(u):
    u = np.asarray(u, float)
    p = np.stack([np.interp(u, U, PLAN[:, 0]), np.interp(u, U, PLAN[:, 1])], -1)
    n = np.stack([np.interp(u, U, NORM[:, 0]), np.interp(u, U, NORM[:, 1])], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return p, n


def us(y):
    """u de um ponto da lateral (ou das curvas de canto) pela posição y — metade dianteira usa o trecho
    da frente até o fim da lateral; metade traseira, o resto."""
    y = np.asarray(y, float)
    k = len(_front) + len(_side)
    return np.where(y < 0, np.interp(y, PLAN[:k, 1], U[:k]), np.interp(y, PLAN[len(_front):, 1], U[len(_front):]))


def uf(x):
    """u de um ponto da face dianteira pela posição x."""
    return np.interp(x, _front[:, 0], U[:len(_front)])


def ur(x):
    """u de um ponto da face traseira pela posição x."""
    k0 = len(_front) + len(_side)
    xs = PLAN[k0:, 0][::-1]; uu = U[k0:][::-1]
    return np.interp(x, xs, uu)


# ---------------------------------------------------------------- alturas de baixo e de cima
_ztop_pts = [(float(uf(0.0)), 0.728), (float(uf(0.40)), 0.729), (float(uf(0.66)), 0.736), (float(us(-1.95)), 0.748),
             (float(us(-1.70)), 0.775), (float(us(-1.31)), 0.828), (float(us(-0.76)), 0.905), (float(us(-0.20)), 0.936),
             (float(us(0.60)), 0.956), (float(us(1.35)), 0.982), (float(us(1.75)), 0.996), (float(us(2.08)), 1.0),
             (float(ur(0.55)), 1.002), (float(ur(0.0)), 1.004)]
Z_TOP = Pchip(*zip(*_ztop_pts))
_zbot_pts = [(float(uf(0.0)), 0.195), (float(uf(0.55)), 0.205), (float(us(-1.95)), 0.24), (float(us(-1.72)), 0.27),
             (float(us(-1.0)), 0.238), (float(us(1.0)), 0.238), (float(us(1.72)), 0.30), (float(us(2.05)), 0.32),
             (float(ur(0.5)), 0.305), (float(ur(0.0)), 0.30)]
Z_BOT = Pchip(*zip(*_zbot_pts))

# ---------------------------------------------------------------- perfis verticais (recuo pela normal)
# (u, [(z, off), ...]) — off em metros ao longo da normal em planta (negativo = para dentro)
_K = [
    (float(uf(0.0)), [(0.19, -0.075), (0.23, -0.042), (0.30, -0.013), (0.40, 0.0), (0.47, -0.002), (0.53, -0.012),
                      (0.575, -0.026), (0.595, -0.042), (0.612, -0.062), (0.64, -0.074), (0.69, -0.088), (0.712, -0.104), (0.73, -0.125)]),
    (float(uf(0.55)), [(0.20, -0.068), (0.24, -0.04), (0.30, -0.013), (0.40, 0.0), (0.47, -0.002), (0.53, -0.012),
                       (0.575, -0.026), (0.595, -0.038), (0.612, -0.048), (0.64, -0.056), (0.69, -0.072), (0.712, -0.09), (0.736, -0.112)]),
    (float(us(-1.95)), [(0.24, -0.05), (0.30, -0.02), (0.40, -0.002), (0.50, -0.004), (0.56, -0.013), (0.60, -0.022),
                        (0.65, -0.032), (0.70, -0.05), (0.76, -0.085)]),
    (float(us(-1.62)), [(0.26, -0.04), (0.32, -0.015), (0.42, -0.002), (0.52, 0.0), (0.60, -0.006), (0.68, -0.02),
                        (0.74, -0.04), (0.79, -0.07)]),
    (float(us(-1.31)), [(0.21, -0.05), (0.26, -0.03), (0.32, -0.012), (0.42, -0.002), (0.52, 0.0), (0.62, -0.004),
                        (0.70, -0.014), (0.77, -0.03), (0.81, -0.05), (0.835, -0.07)]),
    (float(us(0.0)), [(0.21, -0.062), (0.24, -0.042), (0.28, -0.022), (0.34, -0.008), (0.45, -0.001), (0.55, 0.0),
                      (0.65, -0.004), (0.75, -0.012), (0.83, -0.025), (0.89, -0.04), (0.93, -0.055), (0.96, -0.067)]),
    (float(us(1.31)), [(0.21, -0.06), (0.24, -0.04), (0.28, -0.02), (0.34, -0.007), (0.45, -0.001), (0.55, 0.0),
                       (0.65, -0.004), (0.75, -0.012), (0.85, -0.026), (0.92, -0.042), (0.96, -0.056), (0.99, -0.068)]),
    (float(us(1.85)), [(0.30, -0.045), (0.36, -0.016), (0.45, -0.002), (0.55, 0.0), (0.65, -0.004), (0.75, -0.012),
                       (0.85, -0.025), (0.93, -0.04), (0.97, -0.055), (1.0, -0.07)]),
    (float(us(2.10)), [(0.32, -0.05), (0.38, -0.018), (0.46, -0.003), (0.55, 0.0), (0.64, -0.008), (0.69, -0.02),
                       (0.712, -0.036), (0.76, -0.046), (0.85, -0.05), (0.93, -0.056), (0.97, -0.062), (1.0, -0.078)]),
    (float(ur(0.0)), [(0.30, -0.06), (0.35, -0.025), (0.43, -0.004), (0.53, 0.0), (0.63, -0.008), (0.68, -0.02),
                      (0.70, -0.04), (0.72, -0.056), (0.80, -0.06), (0.90, -0.062), (0.96, -0.066), (1.004, -0.076)]),
]
_KU = np.array([k[0] for k in _K])
_KF = [Pchip(*zip(*k[1])) for k in _K]


def off(u, z):
    """Recuo pela normal em (u, z): mistura suave dos dois perfis-chave vizinhos."""
    u = np.asarray(u, float); z = np.asarray(z, float)
    u, z = np.broadcast_arrays(u, z)
    k = np.clip(np.searchsorted(_KU, u) - 1, 0, len(_KU) - 2)
    t = G['smoothstep']((u - _KU[k]) / (_KU[k + 1] - _KU[k]))
    out = np.empty(u.shape)
    for i in range(len(_KU) - 1):
        m = k == i
        if m.any(): out[m] = (1 - t[m]) * _KF[i](z[m]) + t[m] * _KF[i + 1](z[m])
    return out


def S(u, z):
    """Ponto da faixa (metade esquerda, x >= 0)."""
    u = np.asarray(u, float); z = np.asarray(z, float)
    u, z = np.broadcast_arrays(u, z)
    p, n = plan(u)
    o = off(u, z)[..., None]
    xy = p + n * o
    return np.stack([xy[..., 0], xy[..., 1], z], -1)


def T(u):
    """Borda de cima da faixa (linha de ombro) em u."""
    u = np.asarray(u, float)
    return S(u, Z_TOP(u))


def band_param(c):
    """Converte uma curva no espaço de parâmetros da faixa [(u, z)] (ou z relativo 'top'/'bot') em 3D."""
    c = np.asarray(c, float)
    return S(c[..., 0], c[..., 1])


# ---------------------------------------------------------------- pontos de cima (cabine)
COWL_Y = -0.76              # canto do para-brisa na cintura (pé da coluna A), em y da lateral (foto 1)
DECK_Y = 1.72               # canto da vigia na cintura (pé da coluna C)
U_COWL, U_DECK = float(us(COWL_Y)), float(us(DECK_Y))
U_FCORNER = float(us(-1.95))     # fim da borda dianteira do capô / começo do topo do para-lama
U_RCORNER = float(us(2.08))      # canto traseiro da tampa

# posições medidas na foto 1 (câmera reconstruída pelas rodas): base do para-brisa no centro em
# y ≈ -0,84, topo em y ≈ -0,21 (≈ 34° de inclinação), coluna B entre 0,22 e 0,30, fim do vidro
# lateral em 1,03 (cintura) / 0,955 (teto); alturas pelas medidas oficiais (1,385 m no teto)
COWL_C = np.array([0.0, -0.85, 0.928])       # base do para-brisa no centro (atrás do capô)
WS_TOP_C = np.array([0.0, -0.235, 1.374])    # topo do para-brisa no centro
A_TOP = np.array([0.625, -0.160, 1.346])     # canto de cima da coluna A
C_TOP = np.array([0.628, 1.060, 1.350])      # canto de cima da coluna C
BL_TOP_C = np.array([0.0, 1.120, 1.375])     # topo da vigia no centro
DECK_C = np.array([0.0, 1.735, 1.026])       # base da vigia no centro
TRUNK_REAR_C = None                          # = T(L) (calculado)


def hood_centerline(n):
    y = np.linspace(float(T(0.0)[1]), COWL_C[1], n)
    z = Pchip([T(0.0)[1], -1.90, -1.60, -1.30, -1.05, COWL_C[1]], [T(0.0)[2], 0.770, 0.826, 0.868, 0.902, COWL_C[2]])(y)
    return np.stack([np.zeros(n), y, z], 1)


def cowl_line(n):
    """Base do para-brisa (fim do capô): do centro ao canto na cintura, curva para trás nas pontas."""
    c = T(U_COWL)
    pts = [COWL_C, [0.30, -0.842, 0.926], [0.55, -0.822, 0.921], [0.70, -0.795, 0.913], c]
    return curve(pts, n)


def ws_top_edge(n):
    return curve([WS_TOP_C, [0.30, -0.222, 1.371], [0.50, -0.198, 1.362], A_TOP], n)


def a_line(n):
    """Coluna A (borda de fora do para-brisa), do pé na cintura até o teto — levemente convexa."""
    c = T(U_COWL)
    return curve([c, [0.745, -0.575, 1.030], [0.700, -0.385, 1.152], [0.660, -0.250, 1.272], A_TOP], n)


def roof_rail(n):
    return curve([A_TOP, [0.640, 0.25, 1.363], [0.643, 0.68, 1.364], C_TOP], n)


def bl_top_edge(n):
    return curve([BL_TOP_C, [0.30, 1.110, 1.372], [0.50, 1.090, 1.364], C_TOP], n)


def c_line(n):
    """Borda de fora da vigia / coluna C, do teto até o canto na cintura (pé da coluna C)."""
    d = T(U_DECK)
    return curve([C_TOP, [0.648, 1.26, 1.262], [0.672, 1.47, 1.135], [0.705, 1.64, 1.048], d], n)


def deck_line(n):
    d = T(U_DECK)
    return curve([DECK_C, [0.30, 1.732, 1.025], [0.55, 1.726, 1.02], d], n)


def roof_centerline(n):
    return curve([WS_TOP_C, [0, 0.05, 1.393], [0, 0.45, 1.400], [0, 0.85, 1.394], BL_TOP_C], n)


def ws_centerline(n):
    return curve([COWL_C, [0, -0.65, 1.073], [0, -0.44, 1.232], WS_TOP_C], n)


def bl_centerline(n):
    return curve([BL_TOP_C, [0, 1.33, 1.278], [0, 1.54, 1.138], DECK_C], n)


def trunk_centerline(n):
    tr = T(L)
    y = np.linspace(DECK_C[1], tr[1], n)
    z = Pchip([DECK_C[1], 1.85, 2.02, tr[1]], [DECK_C[2], 1.03, 1.024, tr[2]])(y)
    return np.stack([np.zeros(n), y, z], 1)


def band_curve(u0, u1, n, zf=None):
    """Curva ao longo da faixa de u0 a u1 numa altura (função de u) — padrão: a borda de cima."""
    u = np.linspace(u0, u1, n)
    z = Z_TOP(u) if zf is None else zf(u)
    return S(u, z)


# ---------------------------------------------------------------- patches de cima (metade esquerda)
def coons_crown(s0, s1, t0, t1):
    """Coons com x/y misturados linearmente e z com t² (borda t=0 = eixo de simetria, sem quina)."""
    lin = coons(s0, s1, t0, t1)
    quad = coons(s0, s1, t0, t1, ht=lambda t: t * t)
    lin[..., 2] = quad[..., 2]
    return lin


def hood_patch(ns, nt_front, nt_side):
    """Capô + topo dos para-lamas: s=0 borda da frente (centro → canto), t=1 borda lateral (canto → pé
    da coluna A); devolve a grade (n_s, n_t) com s ao longo do carro... organizada como (ns_long, nt_lat).
    Aqui usamos: linhas = posição longitudinal (frente → para-brisa), colunas = do centro para fora."""
    front = band_curve(0.0, U_FCORNER, nt_front)                 # borda da frente: centro → canto
    side = band_curve(U_FCORNER, U_COWL, ns)                     # borda lateral: canto → pé da coluna A
    center = hood_centerline(ns)
    rear = cowl_line(nt_front)
    # grade (ns, nt): linha i = longitudinal; coluna j = do centro (j=0) para fora (j=nt-1)
    return coons_crown(front, rear, center, side)


def trunk_patch(ns, nt):
    front = deck_line(nt)
    rear = band_curve(L, U_RCORNER, nt)                          # borda de trás: centro → canto
    side = band_curve(U_DECK, U_RCORNER, ns)
    center = trunk_centerline(ns)
    return coons_crown(front, rear, center, side)


def windshield_patch(ns, nt):
    return coons_crown(cowl_line(nt), ws_top_edge(nt), ws_centerline(ns), a_line(ns))


def roof_patch(ns, nt):
    return coons_crown(ws_top_edge(nt), bl_top_edge(nt), roof_centerline(ns), roof_rail(ns))


def backlight_patch(ns, nt):
    return coons_crown(bl_top_edge(nt), deck_line(nt), bl_centerline(ns), c_line(ns))


def cabin_side(ns, nt, bulge=0.022):
    """Lateral da cabine (vidros e colunas): s ao longo do carro (coluna A → coluna C), t da cintura ao
    trilho do teto. Um leve abaulamento para fora (vidros curvos)."""
    belt = band_curve(U_COWL, U_DECK, ns)
    rail = roof_rail(ns)
    a = a_line(nt); c = c_line(nt)[::-1]
    Gd = coons(a, c, belt, rail)          # (ns, nt): linhas s ao longo do carro, colunas t de baixo para cima
    t = np.linspace(0, 1, nt)[None, :]; s = np.linspace(0, 1, ns)[:, None]
    Gd[..., 0] += bulge * np.sin(np.pi * t) * np.sin(np.pi * s) ** 0.3
    return Gd
