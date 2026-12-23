# Interior do Ford Escort XR3 1986, modelado por script (executado por escort_xr3.py): o modelo original só traz uma
# silhueta preta. Referencial do Blender: frente -Y, cima +Z, motorista em +X; medidas em metros, dentro da lataria.
import bpy, bmesh, math
import numpy as np
from mathutils import Matrix, Vector

M = {}              # nome do material -> material (preenchido por escort_xr3.py)
XM = 0.335          # centro do banco do motorista


def _malha(bm, mat, angulo=40):
    me = bpy.data.meshes.new('t')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M[mat])
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.set_sharp_from_angle(angle=math.radians(angulo))
    me.uv_layers.new(name='UVMap')
    return me


def caixa(c, t, mat, bisel=0.004, seg=2, rot=(0, 0, 0), molda=None):
    """Caixa de centro c, tamanho t, cantos arredondados; rot em graus; molda(v) deforma antes do bisel."""
    from mathutils import Euler
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector([a * b for a, b in zip(v.co, t)])
        if molda:
            v.co = Vector(molda(v.co.copy()))
    if bisel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bisel, min(t) * 0.45), segments=seg, affect='EDGES', profile=0.5)
    R = Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
    bm.transform(Matrix.Translation(Vector(c)) @ R)
    return _malha(bm, mat)


def cilindro(a, b, r, mat, lados=16, r2=None):
    a, b = Vector(a), Vector(b)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=lados, radius1=r, radius2=r if r2 is None else r2, depth=(b - a).length)
    bm.transform(Matrix.Translation((a + b) / 2) @ (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4())
    return _malha(bm, mat)


def loft(secoes, mat, fechar=True, angulo=50):
    """Liga seções (listas de pontos 3D com o mesmo número de pontos, cada uma um anel fechado)."""
    bm = bmesh.new()
    aneis = [[bm.verts.new(p) for p in s] for s in secoes]
    n = len(secoes[0])
    for A, B in zip(aneis, aneis[1:]):
        for i in range(n):
            bm.faces.new((A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]))
    if fechar:
        bm.faces.new(aneis[0][::-1])
        bm.faces.new(aneis[-1])
    return _malha(bm, mat, angulo)


def perfil_x(pts, x0, x1, mat, bisel=0.006, encolhe=None):
    """Perfil lateral [(y, z), ...] esticado de x0 a x1; encolhe(x, y, z) -> ponto ajusta as pontas."""
    bm = bmesh.new()
    aj = encolhe or (lambda x, y, z: (x, y, z))
    A = [bm.verts.new(aj(x0, y, z)) for y, z in pts]
    B = [bm.verts.new(aj(x1, y, z)) for y, z in pts]
    n = len(pts)
    for i in range(n):
        bm.faces.new((A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]))
    bm.faces.new(A[::-1])
    bm.faces.new(B)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if bisel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bisel, segments=2, affect='EDGES', profile=0.5, clamp_overlap=True)
    return _malha(bm, mat)


def chapa(pts, mat, esp=0.006, eixo=(1, 0, 0)):
    """Polígono plano com espessura ao longo do eixo."""
    e = Vector(eixo) * esp
    return loft([[Vector(p) for p in pts], [Vector(p) + e for p in pts]], mat, angulo=30)


def almofada(cx, larg, eixo, esp, mat, aba=0.0, aba_larg=0.075, n=9, cost=1.0):
    """Estofado: eixo = pontos (y, z) da linha de trás/baixo até a ponta; esp = espessura em cada ponto. As abas laterais
    sobem `aba` acima do centro (bancos esportivos). A seção é uma superelipse com o topo em concha."""
    E = np.array(eixo, float)
    T = np.gradient(E, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    N = np.stack([-T[:, 1], T[:, 0]], 1)                     # normal: para o lado do ocupante
    if N[:, 1].sum() < 0:
        N = -N
    k = len(E)
    ang = np.linspace(0, 2 * math.pi, 28, endpoint=False)
    secoes = []
    for i in range(k):
        borda = min(i, k - 1 - i)
        f = (0.82, 0.96, 1.0)[min(borda, 2)]
        s = []
        for a in ang:
            ca, sa = math.cos(a), math.sin(a)
            u = math.copysign(abs(ca) ** 0.45, ca) * larg / 2 * f
            h = math.copysign(abs(sa) ** 0.5, sa) * esp[i] / 2 * f
            if h > 0 and aba:
                d = max(0.0, (abs(u) - (larg / 2 - aba_larg)) / aba_larg)
                h += aba * math.sin(min(1, d) * math.pi * 0.8) * min(1, borda / 1.5 + 0.35)
            s.append((cx + u, E[i, 0] + N[i, 0] * h, E[i, 1] + N[i, 1] * h))
        secoes.append(s)
    return loft(secoes, mat, angulo=70)


def curva(p0, p1, p2, n):
    t = np.linspace(0, 1, n)[:, None]
    p0, p1, p2 = (np.array(p, float) for p in (p0, p1, p2))
    return ((1 - t) ** 2 * p0 + 2 * t * (1 - t) * p1 + t ** 2 * p2).tolist()


def banco(cx):
    """Banco dianteiro esportivo: abas em tecido liso, faixa central xadrez cinza e apoio de cabeça vazado."""
    out = [almofada(cx, 0.49, curva((-0.17, 0.375), (0.05, 0.36), (0.26, 0.335), 9), [0.12, 0.14, 0.145, 0.145, 0.145, 0.14, 0.14, 0.14, 0.13],
                    'Tecido_Preto', aba=0.045)]
    enc = curva((0.255, 0.36), (0.30, 0.66), (0.405, 0.93), 11)
    # a normal do encosto olha para a frente (-Y)
    out.append(encosto(cx, 0.47, enc, [0.10, 0.12, 0.125, 0.125, 0.12, 0.115, 0.11, 0.105, 0.10, 0.09, 0.07], 'Tecido_Preto', aba=0.05))
    out.append(almofada(cx, 0.27, curva((-0.155, 0.405), (0.05, 0.39), (0.21, 0.365), 7), [0.09] * 7, 'Tecido_Cinza'))
    out.append(encosto(cx, 0.26, curva((0.245, 0.45), (0.285, 0.67), (0.375, 0.875), 8), [0.142] * 8, 'Tecido_Cinza'))
    for z in (0.53, 0.63, 0.73, 0.82):                                      # costuras do encosto
        y = 0.262 + (z - 0.45) * 0.30
        out.append(caixa((cx, y - 0.0625, z), (0.235, 0.004, 0.006), 'Tecido_Preto', 0))
    out.append(encosto(cx, 0.27, curva((0.415, 0.975), (0.43, 1.03), (0.45, 1.085), 6), [0.07, 0.085, 0.09, 0.09, 0.085, 0.07], 'Tecido_Preto'))
    for x in (-0.06, 0.06):
        out.append(cilindro((cx + x, 0.395, 0.90), (cx + x, 0.425, 1.0), 0.006, 'Metal_Interior', 8))
    for x in (-0.19, 0.19):                                                 # trilhos
        out.append(caixa((cx + x, 0.04, 0.245), (0.035, 0.46, 0.05), 'Plastico_Interior'))
    out.append(cilindro((cx + 0.245, 0.27, 0.36), (cx + 0.268, 0.27, 0.36), 0.035, 'Plastico_Interior', 18))   # manopla do encosto
    return out


def encosto(cx, larg, eixo, esp, mat, aba=0.0):
    """Como `almofada`, com a face do ocupante virada para a frente do carro."""
    me = almofada(cx, larg, [(-y, z) for y, z in eixo][::-1], esp[::-1], mat, aba=0)
    if aba:
        E = np.array(eixo, float)
        co = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        for v in co:
            yc = -np.interp(v[2], E[:, 1], E[:, 0])
            d = max(0.0, (abs(v[0] - cx) - (larg / 2 - 0.08)) / 0.08)
            alto = max(0.0, min(1, (E[-1, 1] - v[2]) / 0.16))
            if v[1] > yc:
                v[1] += aba * math.sin(min(1, d) * math.pi * 0.8) * alto
        me.vertices.foreach_set('co', co.reshape(-1))
    me.transform(Matrix.Scale(-1, 4, Vector((0, 1, 0))))
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    return me


def traseiro():
    """Banco de trás inteiriço, com as laterais e a tampa do porta-malas."""
    out = [almofada(0, 1.16, curva((0.70, 0.40), (0.92, 0.39), (1.12, 0.36), 7), [0.13, 0.16, 0.17, 0.17, 0.17, 0.16, 0.15], 'Tecido_Preto'),
           encosto(0, 1.16, curva((1.10, 0.40), (1.16, 0.62), (1.27, 0.84), 8), [0.12, 0.13, 0.135, 0.135, 0.13, 0.12, 0.11, 0.09], 'Tecido_Preto')]
    for x in (-0.29, 0.29):
        out.append(almofada(x, 0.42, curva((0.73, 0.42), (0.92, 0.41), (1.06, 0.385), 6), [0.13] * 6, 'Tecido_Cinza'))
        out.append(encosto(x, 0.42, curva((1.105, 0.48), (1.155, 0.63), (1.235, 0.79), 6), [0.142] * 6, 'Tecido_Cinza'))
    return out


def painel():
    ponta = lambda x, y, z: (x * (0.985 if y < -0.7 else 1), y, z)
    out = [perfil_x([(-0.80, 0.60), (-0.80, 0.868), (-0.66, 0.882), (-0.47, 0.872), (-0.432, 0.850), (-0.425, 0.800), (-0.455, 0.745), (-0.445, 0.72), (-0.455, 0.66), (-0.52, 0.60)],
                    -0.672, 0.672, 'Painel_Preto', 0.007, ponta),
           # faixa inferior mais clara, com o porta-luvas
           perfil_x([(-0.60, 0.50), (-0.60, 0.61), (-0.462, 0.665), (-0.452, 0.655), (-0.50, 0.50)], -0.66, 0.66, 'Plastico_Interior', 0.005),
           caixa((-0.40, -0.452, 0.700), (0.40, 0.012, 0.052), 'Plastico_Interior', 0.004, rot=(-6, 0, 0)),
           caixa((-0.40, -0.470, 0.600), (0.42, 0.016, 0.105), 'Painel_Preto', 0.006, rot=(-22, 0, 0)),
           caixa((-0.40, -0.449, 0.632), (0.07, 0.012, 0.018), 'Metal_Interior', 0.003, rot=(-22, 0, 0))]
    # cobertura dos instrumentos, com o miolo recuado
    x = XM - 0.02
    out += [perfil_x([(-0.60, 0.865), (-0.57, 0.975), (-0.41, 0.992), (-0.395, 0.980), (-0.41, 0.972), (-0.53, 0.960), (-0.55, 0.865)], x - 0.215, x + 0.215, 'Painel_Preto', 0.004),
            caixa((x - 0.207, -0.475, 0.905), (0.016, 0.16, 0.15), 'Painel_Preto', 0.005, molda=lambda v: (v.x, v.y + (0.03 if v.z < 0 else 0), v.z)),
            caixa((x + 0.207, -0.475, 0.905), (0.016, 0.16, 0.15), 'Painel_Preto', 0.005, molda=lambda v: (v.x, v.y + (0.03 if v.z < 0 else 0), v.z)),
            caixa((x, -0.468, 0.862), (0.40, 0.05, 0.026), 'Painel_Preto', 0.004)]
    out += instrumentos(x)
    # console central: difusores, rádio, ar e acendedor
    out.append(perfil_x([(-0.66, 0.30), (-0.66, 0.80), (-0.428, 0.838), (-0.418, 0.80), (-0.418, 0.62), (-0.40, 0.44), (-0.36, 0.30)], -0.125, 0.125, 'Plastico_Interior', 0.006))
    out += difusor(-0.06, -0.417, 0.812, 0.105) + difusor(0.06, -0.417, 0.812, 0.105)
    out += difusor(0.585, -0.420, 0.812, 0.12) + difusor(-0.585, -0.420, 0.812, 0.12)
    out += [caixa((0, -0.415, 0.735), (0.20, 0.014, 0.058), 'Painel_Preto', 0.004), caixa((0, -0.407, 0.752), (0.115, 0.004, 0.014), 'Mostrador', 0.001),
            caixa((0, -0.407, 0.725), (0.12, 0.004, 0.012), 'Metal_Interior', 0.001)]
    for s in (-1, 1):
        out.append(cilindro((s * 0.082, -0.41, 0.735), (s * 0.082, -0.392, 0.735), 0.012, 'Metal_Interior', 14))
    out.append(caixa((0, -0.412, 0.662), (0.20, 0.014, 0.062), 'Painel_Preto', 0.004))
    for i, z in enumerate((0.678, 0.662, 0.646)):
        out.append(caixa((0, -0.404, z), (0.15, 0.002, 0.003), 'Marcacao', 0))
        out.append(caixa((-0.05 + 0.045 * i, -0.400, z), (0.012, 0.014, 0.012), 'Metal_Interior', 0.002))
    for i in range(4):
        out.append(caixa((-0.069 + 0.046 * i, -0.408, 0.598), (0.036, 0.014, 0.024), 'Painel_Preto', 0.003))
    out.append(cilindro((0, -0.405, 0.545), (0, -0.392, 0.545), 0.013, 'Metal_Interior', 14))
    return out


def difusor(x, y, z, larg, alt=0.045):
    out = [caixa((x, y, z), (larg, 0.014, alt), 'Painel_Preto', 0.004)]
    for i in range(4):
        out.append(caixa((x, y + 0.006, z - alt * 0.33 + i * alt * 0.22), (larg - 0.014, 0.008, 0.003), 'Plastico_Interior', 0, rot=(25, 0, 0)))
    return out


def instrumentos(x):
    """Velocímetro e conta-giros grandes, combustível e temperatura no meio: marcas e ponteiros em relevo."""
    y, z0 = -0.500, 0.918
    out = [caixa((x, y - 0.012, z0 - 0.002), (0.395, 0.012, 0.104), 'Mostrador_Fundo', 0.003)]

    def relogio(cx, cz, r, marcas, ini, fim, ponteiro, larg=0.0022):
        fundo = cilindro((cx, y - 0.007, cz), (cx, y - 0.003, cz), r, 'Mostrador', 28)
        out.append(fundo)
        for k in range(marcas):
            a = math.radians(ini + (fim - ini) * k / (marcas - 1))
            longo = k % 2 == 0
            rr = r * (0.80 if longo else 0.86)
            out.append(caixa((cx + math.cos(a) * rr, y - 0.0015, cz + math.sin(a) * rr), (r * (0.24 if longo else 0.13), 0.002, larg), 'Marcacao', 0, rot=(0, -math.degrees(a), 0)))
        a = math.radians(ponteiro)
        out.append(caixa((cx + math.cos(a) * r * 0.38, y + 0.0015, cz + math.sin(a) * r * 0.38), (r * 0.85, 0.002, larg * 1.3), 'Ponteiro', 0, rot=(0, -math.degrees(a), 0)))
        out.append(cilindro((cx, y - 0.002, cz), (cx, y + 0.004, cz), r * 0.13, 'Painel_Preto', 12))
    # (o motorista olha para -Y: +X fica à esquerda dele, então o zero vai em baixo e à esquerda = ângulo negativo em +X)
    relogio(x + 0.105, z0, 0.045, 19, -50, 230, -46)
    relogio(x - 0.105, z0, 0.045, 15, -50, 230, -46)
    relogio(x + 0.031, z0 + 0.012, 0.022, 5, 0, 180, 45, 0.0018)
    relogio(x - 0.031, z0 + 0.012, 0.022, 5, 0, 180, 130, 0.0018)
    for i, m in enumerate(('Aviso_Verde', 'Aviso_Vermelho', 'Aviso_Vermelho', 'Aviso_Verde')):
        out.append(caixa((x - 0.036 + 0.024 * i, y - 0.003, z0 - 0.028), (0.014, 0.003, 0.007), m, 0.001))
    return out


def volante(centro, inclinacao):
    """Volante do XR3: aro grosso, dois raios largos caídos e a almofada retangular. Devolve malhas na posição final."""
    r = 0.183
    bm = bmesh.new()
    n, k = 56, 12
    aneis = []
    for i in range(n):
        a = 2 * math.pi * i / n
        ring = []
        for j in range(k):
            b = 2 * math.pi * j / k
            d = r + 0.0145 * math.cos(b)
            ring.append(bm.verts.new((d * math.cos(a), d * math.sin(a), 0.0165 * math.sin(b))))
        aneis.append(ring)
    for i in range(n):
        A, B = aneis[i], aneis[(i + 1) % n]
        for j in range(k):
            bm.faces.new((A[j], B[j], B[(j + 1) % k], A[(j + 1) % k]))
    out = [_malha(bm, 'Volante_Couro', 80)]
    out.append(caixa((0, -0.012, -0.012), (0.150, 0.098, 0.040), 'Plastico_Interior', 0.014, 3, molda=lambda v: (v.x * (1.14 if v.y < 0 else 0.92), v.y, v.z)))
    out.append(caixa((0, -0.010, 0.0085), (0.050, 0.020, 0.003), 'Metal_Interior', 0.001))
    for s in (-1, 1):
        out.append(caixa((s * 0.120, -0.030, -0.012), (0.125, 0.052, 0.013), 'Volante_Couro', 0.005, 2, rot=(0, s * -4, s * 14)))
        out.append(caixa((s * 0.110, -0.027, -0.0045), (0.050, 0.016, 0.003), 'Painel_Preto', 0.001, rot=(0, s * -4, s * 14)))
    out.append(cilindro((0, 0, -0.075), (0, 0, -0.028), 0.030, 'Painel_Preto', 18, 0.038))
    # eixo Z local para o motorista (+Y) e para cima
    i = math.radians(inclinacao)
    z = Vector((0, math.cos(i), math.sin(i)))
    xl = Vector((-1, 0, 0))
    base = Matrix((xl, z.cross(xl), z)).transposed()
    T = Matrix.Translation(Vector(centro)) @ base.to_4x4()
    for me in out:
        me.transform(T)
    return out, base


def coluna(centro, inclinacao):
    i = math.radians(inclinacao)
    z = Vector((0, math.cos(i), math.sin(i)))
    c = Vector(centro)
    out = [caixa(c - z * 0.135, (0.085, 0.095, 0.16), 'Plastico_Interior', 0.012, 3, rot=(-(90 - inclinacao), 0, 0))]
    for s in (-1, 1):
        a = c - z * 0.085 + Vector((s * 0.04, 0, 0))
        out.append(cilindro(a, a + Vector((s * 0.10, 0.012, 0.018)), 0.0055, 'Painel_Preto', 10, 0.0075))
    return out


def assoalho():
    """Assoalho com túnel, parede corta-fogo, soleiras e a chapa dos batentes (aparece com a porta aberta)."""
    out = [perfil_x([(-0.86, 0.42), (-0.70, 0.225), (0.62, 0.215), (0.68, 0.33), (1.32, 0.34), (1.32, 0.325), (0.69, 0.315), (0.63, 0.2), (-0.71, 0.21), (-0.88, 0.41)], -0.715, 0.715, 'Carpete', 0),
           caixa((0, -0.845, 0.64), (1.36, 0.02, 0.46), 'Carpete', 0),
           perfil_x([(-0.80, 0.22), (-0.80, 0.42), (-0.40, 0.345), (0.40, 0.315), (0.62, 0.30), (0.62, 0.22)], -0.095, 0.095, 'Carpete', 0.02)]
    # console baixo, alavanca do câmbio com a coifa e freio de mão
    out += [perfil_x([(-0.42, 0.30), (-0.42, 0.40), (-0.02, 0.385), (0.03, 0.365), (0.03, 0.30)], -0.085, 0.085, 'Plastico_Interior', 0.008),
            cilindro((0, -0.14, 0.385), (0, -0.125, 0.455), 0.050, 'Volante_Couro', 18, 0.014),
            cilindro((0, -0.127, 0.44), (0, -0.105, 0.535), 0.006, 'Metal_Interior', 10),
            cilindro((0, -0.107, 0.525), (0, -0.098, 0.572), 0.017, 'Volante_Couro', 16, 0.021),
            caixa((0.0, 0.20, 0.335), (0.045, 0.16, 0.03), 'Plastico_Interior', 0.008),
            cilindro((0, 0.26, 0.345), (0, 0.10, 0.385), 0.012, 'Volante_Couro', 12)]
    for px, larg in ((XM + 0.13, 0.055), (XM + 0.02, 0.06), (XM - 0.09, 0.045)):              # pedais
        out.append(caixa((px, -0.665, 0.345), (larg, 0.012, 0.06), 'Volante_Couro', 0.004, rot=(-28, 0, 0)))
        out.append(cilindro((px, -0.675, 0.36), (px, -0.72, 0.60), 0.007, 'Painel_Preto', 8))
    for s in (1, -1):
        out.append(caixa((s * 0.735, -0.09, 0.236), (0.075, 1.24, 0.028), 'Plastico_Interior', 0.006))                     # soleira
        out.append(chapa([(s * 0.690, -0.86, 0.22), (s * 0.690, -0.70, 0.22), (s * 0.672, -0.70, 0.86), (s * 0.672, -0.86, 0.86)], 'Plastico_Interior', 0.006, (-s, 0, 0)))
        # lateral traseira: forro, apoio de braço e caixa de roda
        out.append(chapa([(s * 0.700, 0.50, 0.24), (s * 0.700, 1.34, 0.30), (s * 0.660, 1.34, 0.862), (s * 0.672, 0.50, 0.862)], 'Forro_Lateral', 0.006, (-s, 0, 0)))
        out.append(chapa([(s * 0.688, 0.58, 0.42), (s * 0.688, 1.06, 0.45), (s * 0.670, 1.06, 0.74), (s * 0.672, 0.58, 0.74)], 'Tecido_Cinza', 0.006, (-s, 0, 0)))
        # colunas por dentro: batentes da porta na cor do carro
        out.append(chapa([(s * 0.690, 0.530, 0.25), (s * 0.778, 0.530, 0.25), (s * 0.790, 0.530, 0.52), (s * 0.780, 0.530, 0.74), (s * 0.708, 0.500, 0.85), (s * 0.672, 0.500, 0.85)], 'Pintura', 0.004, (0, 1, 0)))
        out.append(chapa([(s * 0.690, -0.700, 0.25), (s * 0.770, -0.690, 0.25), (s * 0.785, -0.712, 0.52), (s * 0.775, -0.712, 0.74), (s * 0.708, -0.680, 0.85), (s * 0.672, -0.680, 0.85)], 'Pintura', 0.004, (0, -1, 0)))
        out.append(caixa((s * 0.742, -0.085, 0.246), (0.076, 1.225, 0.010), 'Pintura', 0))
    return out


def caixa_de_roda(c, r, dentro):
    """Meia-lua sobre a roda, aberta para fora e fechada do lado do carro; `dentro`: forrada de carpete na cabine."""
    s = 1 if c[0] > 0 else -1
    a = np.radians(np.linspace(-14, 194, 21))
    arco = lambda x, raio: [(s * x, c[1] + math.cos(t) * raio, c[2] + math.sin(t) * raio) for t in a]
    out = []
    for x0, x1, r0, r1, m in ((0.575, 0.775, r, r + 0.006, 'Fundo_Preto'),) + (((0.565, 0.690, r + 0.008, r + 0.016, 'Carpete'),) if dentro else ()):
        out.append(loft([arco(x0, r0) + arco(x0, r1)[::-1], arco(x1, r0) + arco(x1, r1)[::-1]], m))
        out.append(loft([arco(x0, r1), arco(x0 + 0.006, r1)], m))
    return out


def teto():
    out = [caixa((0, -0.215, 1.215), (0.215, 0.018, 0.058), 'Painel_Preto', 0.008, 3, rot=(10, 0, 0)),
           caixa((0, -0.2055, 1.2145), (0.200, 0.003, 0.046), 'Espelho', 0.001, rot=(10, 0, 0)),
           cilindro((0, -0.225, 1.235), (0, -0.215, 1.285), 0.007, 'Painel_Preto', 10)]
    for s in (-1, 1):
        out.append(caixa((s * 0.31, -0.150, 1.268), (0.36, 0.13, 0.014), 'Forro_Teto', 0.006, rot=(-14, 0, 0)))
    return out


def forro_porta(s):
    """Forro da porta: chapa, faixa de tecido, apoio de braço, maçaneta, manivela do vidro, bolsa e alto-falante."""
    X = lambda z: 0.712 - (z - 0.25) * 0.050                       # face de dentro da porta em cada altura
    P = lambda y, z, d=0.0: (s * (X(z) - d), y, z)
    out = [chapa([P(-0.655, 0.27), P(0.500, 0.27), P(0.505, 0.62), P(0.462, 0.858), P(-0.640, 0.858), P(-0.665, 0.62)], 'Forro_Lateral', 0.010, (-s, 0, 0)),
           chapa([P(-0.52, 0.52, 0.010), P(0.44, 0.52, 0.010), P(0.43, 0.77, 0.010), P(-0.56, 0.77, 0.010)], 'Tecido_Cinza', 0.006, (-s, 0, 0)),
           caixa((s * 0.690, -0.085, 0.852), (0.050, 1.10, 0.020), 'Plastico_Interior', 0.007),                # peitoril
           caixa((s * 0.655, 0.06, 0.555), (0.065, 0.44, 0.055), 'Plastico_Interior', 0.016, 3),
           caixa((s * 0.672, -0.12, 0.345), (0.045, 0.62, 0.120), 'Plastico_Interior', 0.012, 3),
           cilindro(P(-0.52, 0.40, 0.008), P(-0.52, 0.40, 0.022), 0.066, 'Painel_Preto', 24),
           cilindro(P(-0.52, 0.40, 0.020), P(-0.52, 0.40, 0.026), 0.054, 'Plastico_Interior', 24),
           caixa(P(-0.30, 0.725, 0.020), (0.012, 0.115, 0.048), 'Painel_Preto', 0.005),
           caixa(P(-0.31, 0.725, 0.030), (0.010, 0.075, 0.020), 'Metal_Interior', 0.004),
           cilindro(P(-0.14, 0.655, 0.014), P(-0.14, 0.655, 0.036), 0.020, 'Painel_Preto', 16),
           caixa(P(-0.095, 0.640, 0.036), (0.010, 0.105, 0.017), 'Painel_Preto', 0.004, rot=(-18, 0, 0)),
           cilindro(P(-0.050, 0.625, 0.036), P(-0.050, 0.625, 0.066), 0.010, 'Painel_Preto', 12)]
    return out
