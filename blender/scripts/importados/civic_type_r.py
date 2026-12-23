# Honda Civic Type R 2023 (FL5) — prepara o modelo do Sketchfab para o jogo.
#
# Fonte: "2023 Honda Civic Type R", de Ddiaz Design (CC-BY-NC-SA-4.0)
#        https://sketchfab.com/3d-models/2023-honda-civic-type-r-8c9484184a2b4254aafd67418b8c18db
#
# O original vem em 1:100, com uma malha por material do carro inteiro (mas cada painel solto dentro dela) e as
# rodas em centenas de pedacinhos. Aqui ele vai para metros, os painéis viram peças com nome (portas, capô, tampa,
# para-choques), o aro ganha material próprio (dá para pintar), as lentes viram as do jogo e as partes densas são
# reduzidas. O motor K20C1 e o cofre do modelo ficam (hood.modelEngine no vehicles.config.js).
#
# Uso: blender -b --factory-startup --python blender/scripts/importados/civic_type_r.py [-- --sem-exportar]
import bpy, os, sys
import numpy as np
from mathutils import Matrix, Vector

C = {}
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'comum.py'), encoding='utf-8').read(), C)
SRC = os.path.join(C['REPO'], 'modelos carros 3d', '2023_honda_civic_type_r.glb')
OUT = os.path.join(C['REPO'], 'blender', 'export', 'civic_type_r.glb')
BLEND = os.path.join(C['REPO'], 'blender', 'civic_type_r.blend')
LADO = {1: 'Esquerda', -1: 'Direita'}          # +X = esquerda do carro (motorista)
LADO_M = {1: 'Esquerdo', -1: 'Direito'}
CANTO = lambda sx, sy: '%s_%s' % ('Dianteira' if sy < 0 else 'Traseira', LADO[sx])
TRANSFORMACAO = Matrix.Translation((0, 0, 0.0012)) @ Matrix.Scale(100, 4)
MODELO = 'Honda_CivicTypeRRewardRecycled_2023'
PINTURA = MODELO + 'Paint_Material'
VIDRO = MODELO + 'Window_Material'
LUZ = MODELO + 'LightA_Material'
RODA = MODELO + '_Wheel1A_3D_3DWheel1A_Material'
PINCA = MODELO + '_CallipersCalliperA_Zone_Material'


def materiais():
    M = C['material']
    srgb = lambda h: tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))
    def r(antigo, novo, **kw):
        m = bpy.data.materials.get(antigo)
        if m is not None:
            m.name = novo
            if 'alfa' in kw:                          # vidro e lentes: cor e opacidade daqui, não da textura do original
                for l in list(m.node_tree.links):
                    if l.to_socket.name in ('Alpha', 'Base Color') and l.to_node.type == 'BSDF_PRINCIPLED':
                        m.node_tree.links.remove(l)
        return M(novo, **kw)
    roda = bpy.data.materials[RODA]
    aro, pneu = roda.copy(), roda.copy()
    aro.name, pneu.name = 'Roda_Liga_Type_R', 'Pneu_Type_R'
    M('Roda_Liga_Type_R', metal=0.55, rugosidade=0.35)
    M('Pneu_Type_R', metal=0.0, rugosidade=0.9)
    # a textura das luzes marca de vermelho as zonas que o jogo de origem colore: no farol elas são claras
    frente = bpy.data.materials[LUZ].copy()
    frente.name = 'Luzes_Dianteiras'
    for n in frente.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and any(l.to_socket.name == 'Base Color' for l in n.outputs[0].links):
            im = n.image.copy()
            px = np.array(im.pixels[:]).reshape(-1, 4)
            px[:, :3] = px[:, :3].max(1, keepdims=True)
            im.pixels = px.reshape(-1).tolist()
            im.name = 'Luzes_Dianteiras'
            im.pack()
            n.image = im
    return dict(
        pintura=r(PINTURA, 'Pintura_Type_R', cor=srgb('#ecebe4'), metal=0.1, rugosidade=0.25, clearcoat=1.0),
        vidro=r(VIDRO, 'Vidro', cor=(0.05, 0.07, 0.07), rugosidade=0.03, alfa=0.3),
        vermelha=r('RED_GLASS', 'Lente_Vermelha', cor=(0.42, 0.008, 0.01), rugosidade=0.1, alfa=0.8),
        luz=r(LUZ, 'Luzes_Traseiras'), frente=frente, aro=aro, pneu=pneu,
        disco=r(RODA, 'Disco_Freio'), pinca=r(PINCA, 'Pinca_Freio'),
        farol=M('Lente_Farol', cor=(0.9, 0.9, 0.9), rugosidade=0.05, alfa=0.25),
        re=M('Lente_Re_Branca', cor=(0.85, 0.85, 0.85), rugosidade=0.2, alfa=0.6),
        ambar=M('Lente_Ambar', cor=(0.95, 0.42, 0.02), rugosidade=0.2, alfa=0.8),
    )


def regra(o, m, mn, mx):
    """Peça de cada parte solta do carro ('' = fica fixa, '-' = sai do modelo)."""
    c = (mn + mx) / 2; sz = mx - mn; s = 1 if c[0] > 0 else -1; ax = abs(c[0])
    dentro = min(abs(mn[0]), abs(mx[0])) if mn[0] * mx[0] > 0 else 0        # face de dentro (lado do carro)
    entre = lambda a, b: mn[1] >= a and mx[1] <= b
    if o.name.startswith('LicensePlate'): return '-'
    if o.name.startswith('SeatBelt'): return ''
    if m == VIDRO:
        if c[1] < -1.6 and mx[2] < 0.78:
            return 'Farol' if len_grande(sz) else 'Pisca_Dianteiro'
        if o.name.startswith('WindowInside'): return '-'                    # segunda face dos vidros: só custo
        if c[1] > 1.9 and mx[2] < 0.96 and sz[0] < 0.4:
            if dentro > 0.62: return 'Pisca_Traseiro'
            if 0.35 < dentro < 0.62 and sz[0] > 0.2: return 'Luz_Re'
    # retrovisor (preso na porta)
    if dentro > 0.8 and entre(-0.72, -0.42) and mn[2] > 0.88: return 'Retrovisor_' + LADO_M[s]
    # volante: aro, raios, botões e emblema (a coluna, as alavancas e o painel ficam)
    if 0.16 < mn[0] and mx[0] < 0.57 and entre(-0.53, -0.31) and mn[2] > 0.65 and mx[2] < 0.96 and c[1] > -0.47:
        return 'Volante'
    if m == PINTURA:
        if entre(-2.16, -0.97) and mn[2] > 0.755: return 'Capo'
        if mx[1] < -1.5: return 'Para_Choque_Dianteiro'
        if dentro > 0.6 and entre(-1.78, -0.75) and sz[1] > 0.6: return 'Paralama_' + LADO_M[s]
        if mn[1] > 1.55 and mx[2] < 0.82: return 'Para_Choque_Traseiro'
        if mn[1] > 1.0 and (mn[2] > 0.9 or sz[0] > 1.0) and ax < 0.7: return 'Tampa_Porta_Malas'
        if sz[0] > 1.0 and mn[2] > 1.2: return 'Teto'
    if m.startswith(MODELO + 'Coloured') and entre(-2.0, -1.75) and mn[2] > 0.82 and ax < 0.1: return 'Capo'     # saída de ar
    # portas: chapa, vidro, forro, borrachas e maçaneta. As molduras das colunas (GrilleNoAlpha9) são da carroceria
    if 'GrilleNoAlpha9' in m or 'Base' in m and sz[1] > 1: return PINTURA_FORA if m == PINTURA else ''
    if mn[2] > 0.22 and dentro > (0.58 if mx[2] > 0.95 else 0.655):
        for a, b, nome in ((-0.935, 0.36, ''), (0.17, 1.32, 'Traseira_')):
            if entre(a, b):
                if m == PINTURA: return 'Porta_%s%s' % (nome, LADO[s])
                if m == VIDRO: return 'Vidro_Porta_%s%s' % (nome, LADO[s])
                return 'Forro_Porta_%s%s' % (nome, LADO[s])
    return PINTURA_FORA if m == PINTURA else ''


PINTURA_FORA = 'Carroceria'
len_grande = lambda sz: sz[0] > 0.3


def run(exportar=True):
    objs = C['importar'](SRC, TRANSFORMACAO)
    for o in objs:
        C['uv_unico'](o.data)
    mat = lambda o: o.data.materials[0].name if o.data.materials and o.data.materials[0] else ''
    pecas = {}

    # ---- rodas: centro de cada canto pela caixa de tudo o que é roda
    rodas, partes = {}, [o for o in objs if mat(o).startswith((RODA, PINCA))]
    sinal = lambda o: tuple(int(v) for v in np.sign(C['coords'](o.data).mean(0)[:2]))
    for sx in (1, -1):
        for sy in (1, -1):
            P = np.vstack([C['coords'](o.data) for o in partes if mat(o).startswith(RODA) and sinal(o) == (sx, sy)])
            mn, mx = P.min(0), P.max(0)
            rodas['Roda_' + CANTO(sx, sy)] = dict(c=(mn + mx) / 2, r=(mx[2] - mn[2]) / 2, larg=mx[0] - mn[0])
    mats = None
    tipo = {}
    for o in partes:
        w = rodas['Roda_' + CANTO(*sinal(o))]
        P = C['coords'](o.data) - w['c']
        raio = np.hypot(P[:, 1], P[:, 2]).max()
        tipo[o.name] = 'pinca' if mat(o).startswith(PINCA) else 'pneu' if raio > 0.29 else 'aro' if raio > 0.19 else 'disco'
        nome = 'Roda_' + CANTO(*sinal(o))
        pecas.setdefault(nome.replace('Roda_', 'Pinca_') if tipo[o.name] == 'pinca' else nome, []).append((o.data, tipo[o.name]))
        bpy.data.objects.remove(o)

    # ---- o resto: cada parte solta vai para a sua peça
    fixos = {}
    for o in [o for o in bpy.data.objects if o.type == 'MESH']:
        m = mat(o)
        rot = np.full(len(o.data.polygons), '', dtype=object)
        cen = C['centros'](o.data)
        for fidx, mn, mx in C['ilhas'](o.data):
            nome = regra(o, m, mn, mx)
            if nome == '' and m == LUZ and (mn[1] + mx[1]) / 2 < 0: nome = 'Fixo_Luzes_Dianteiras'
            rot[fidx] = nome
        for nome, me in C['separar'](o, rot).items():
            if nome != '-':
                pecas.setdefault(nome, []).append((me, ''))
        if not len(o.data.polygons):
            bpy.data.objects.remove(o)

    mats = materiais()
    troca = dict(Farol='farol', Pisca_Dianteiro='ambar', Pisca_Traseiro='ambar', Luz_Re='re', Fixo_Luzes_Dianteiras='frente')
    novos = {}
    for nome, lista in pecas.items():
        for me, t in lista:
            chave = t or troca.get(nome)
            if chave:
                me.materials[0] = mats[chave]
        novos[nome] = C['montar'](nome, [me for me, _ in lista])
    for o in [o for o in bpy.data.objects if o.type == 'MESH' and o.name not in novos]:
        C['renomear'](o, 'Fixo_%s_%s' % (mat(o).replace(MODELO, '').replace('_Material', ''), o.name[:12]))
    fixos = C['juntar_fixos']()
    for o in fixos:
        C['renomear'](o, o.name.replace(MODELO, '').replace('_Material', ''))
    for m in bpy.data.materials:
        if m.name.startswith(MODELO):
            m.name = m.name.replace(MODELO, 'TypeR_').replace('_Material', '')
    C['sem_transmissao']()
    C['alfa_recortado']()
    C['texturas_ate'](512)

    # ---- menos triângulos onde não se vê: cofre, interior, freios e luzes
    razao = lambda n: (0.55 if n.startswith('Roda_') else 0.4 if n.startswith('Pinca_') else 0.45 if 'Engine' in n
                       else 0.5 if n.startswith(('Fixo_Interior', 'Forro_', 'Volante')) else 0.6 if 'Luzes' in n
                       else 0.75 if 'Coloured' in n else 1)
    for o in [o for o in bpy.data.objects if o.type == 'MESH']:
        if len(o.data.polygons) > 1200:
            C['dizimar'](o, razao(o.name))

    for nome, w in rodas.items():
        C['origem'](novos[nome], Vector(w['c'].tolist()))
        C['origem'](novos[nome.replace('Roda_', 'Pinca_')], Vector(w['c'].tolist()))
    v = novos['Volante']
    P = C['coords'](v.data)
    centro = (P.min(0) + P.max(0)) / 2
    aro = P[np.linalg.norm(P - centro, axis=1) > 0.15]
    base, _ = C['base_volante'](aro)
    C['origem'](v, Vector(((aro.min(0) + aro.max(0)) / 2).tolist()), base)
    print('triangulos', C['triangulos'](), 'pecas', sorted(novos))
    print('fixos', sorted((o.name, len(o.data.polygons)) for o in bpy.data.objects if o.name.startswith('Fixo_')))
    info = relatorio(novos, rodas)
    if exportar:
        print('glb', C['exportar'](OUT))
        bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)
    return info


def relatorio(novos, rodas):
    """Números para o vehicles.config.js, já no referencial do jogo."""
    g = C['gltf']
    porta = C['coords'](novos['Porta_Esquerda'].data)
    faixa = porta[(porta[:, 2] > 0.5) & (porta[:, 2] < 0.85)]
    i = np.argmin(faixa[:, 1])
    fl = rodas['Roda_Dianteira_Esquerda']; rl = rodas['Roda_Traseira_Esquerda']
    farol = C['coords'](novos['Farol'].data); farol = farol[farol[:, 0] > 0]
    mn, mx = C['caixa_de'](bpy.data.objects)
    corpo = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith(('Roda_', 'Pinca_'))]
    info = dict(
        dobradica=g((faixa[i, 0] - 0.03, faixa[i, 1] + 0.03, 0)), roda_dianteira=g(fl['c']), roda_traseira=g(rl['c']),
        raio=round(float(fl['r']), 3), raio_traseira=round(float(rl['r']), 3), larg=round(float(fl['larg']), 3),
        entre_eixos=round(float(rl['c'][1] - fl['c'][1]), 3), farol=g((farol.min(0) + farol.max(0)) / 2),
        volante=g(novos['Volante'].matrix_world.translation), caixa=[g(mn), g(mx)],
        folga_dianteira=C['folga_paralama'](fl['c'], corpo, fl['r'], fl['larg'] / 2),
        folga_traseira=C['folga_paralama'](rl['c'], corpo, rl['r'], rl['larg'] / 2),
    )
    for k, val in info.items():
        print(k, val)
    return info


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    run(exportar='--sem-exportar' not in args)
