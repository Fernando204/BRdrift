# Ford Escort XR3 1986 — prepara o modelo do Sketchfab para o jogo.
#
# Fonte: "1986 Ford Escort XR3", de Ezo (CC-BY-4.0); endereço no asset.extras do GLB original.
#
# A lataria original já traz o desenho das portas, do capô e da tampa como partes soltas: aqui elas viram peças. O
# interior era só uma silhueta preta e é modelado em escort_interior.py. As faixas laterais ficam numa textura branca com
# as linhas pretas (a cor do carro multiplica a textura, então a faixa continua preta em qualquer cor).
#
# Uso: blender -b --factory-startup --python blender/scripts/importados/escort_xr3.py [-- --sem-exportar]
import bpy, os, sys
import numpy as np
from mathutils import Matrix, Vector

AQUI = os.path.dirname(os.path.abspath(__file__))
C, I = {}, {}
exec(open(os.path.join(AQUI, 'comum.py'), encoding='utf-8').read(), C)
exec(open(os.path.join(AQUI, 'escort_interior.py'), encoding='utf-8').read(), I)
SRC = os.path.join(C['REPO'], 'modelos carros 3d', '1986_ford_escort_xr3.glb')
OUT = os.path.join(C['REPO'], 'blender', 'export', 'escort_xr3.glb')
BLEND = os.path.join(C['REPO'], 'blender', 'escort_xr3.blend')
LADO = {1: 'Esquerda', -1: 'Direita'}
LADO_M = {1: 'Esquerdo', -1: 'Direito'}
CANTO = lambda sx, sy: '%s_%s' % ('Dianteira' if sy < 0 else 'Traseira', LADO[sx])
VOLANTE, INCLINACAO = (0.335, -0.300, 0.835), 24          # centro do aro e ângulo do eixo com a horizontal


def materiais():
    M = C['material']
    srgb = lambda h: tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))
    def r(antigo, novo, **kw):
        bpy.data.materials[antigo].name = novo
        return M(novo, **kw)
    out = dict(
        Pintura=r('material', 'Pintura_Escort', metal=0.05, rugosidade=0.28, clearcoat=1.0),
        plastico=r('XR3_plastic', 'Plastico_Preto', cor=srgb('#1d1e1f'), rugosidade=0.55),
        metal=r('XR3_metal', 'Metal_Claro', cor=(0.7, 0.7, 0.7), metal=0.9, rugosidade=0.22),
        cromo=r('XR3_chrome', 'Espelho', cor=(0.85, 0.85, 0.85), metal=1.0, rugosidade=0.05),
        vidro=r('GLASS_shader', 'Vidro', cor=(0.05, 0.07, 0.07), rugosidade=0.03, alfa=0.25),
        ambar=r('GLASS_orange', 'Lente_Ambar', cor=(0.9, 0.32, 0.01), rugosidade=0.15, alfa=0.8),
        farol=r('GLASS_shader_headlight', 'Lente_Farol', cor=(0.9, 0.9, 0.9), rugosidade=0.05, alfa=0.3),
        vermelha=r('GLASS_red', 'Lente_Vermelha', cor=(0.55, 0.01, 0.01), rugosidade=0.15, alfa=0.85),
        re=r('GLASS_shader_normals', 'Lente_Re_Branca', cor=(0.85, 0.85, 0.85), rugosidade=0.2, alfa=0.75),
        aro=r('XR3_wheel', 'Roda_Liga_XR3', cor=srgb('#c9ccd0'), metal=0.75, rugosidade=0.32),
        pneu=r('XR3_tire', 'Pneu', cor=srgb('#1a1a1b'), rugosidade=0.9),
        fosco=r('Body_matteblack', 'Preto_Fosco', cor=srgb('#161617'), rugosidade=0.7),
        fundo=r('VOID', 'Fundo_Preto', cor=srgb('#0e0e0f'), rugosidade=0.95),
        placa=r('ezo_plate', 'Placa'), letras=r('XR3_lettering', 'Letreiro'),
    )
    interior = dict(
        Painel_Preto=dict(cor=srgb('#232426'), rugosidade=0.7), Plastico_Interior=dict(cor=srgb('#34363a'), rugosidade=0.65),
        Tecido_Preto=dict(cor=srgb('#2a2b2e'), rugosidade=0.95), Tecido_Cinza=dict(cor=srgb('#73767c'), rugosidade=0.95),
        Forro_Lateral=dict(cor=srgb('#3a3c40'), rugosidade=0.8), Forro_Teto=dict(cor=srgb('#8d8c87'), rugosidade=0.95),
        Carpete=dict(cor=srgb('#26272a'), rugosidade=1.0), Metal_Interior=dict(cor=(0.55, 0.55, 0.55), metal=0.9, rugosidade=0.3),
        Volante_Couro=dict(cor=srgb('#1c1d1f'), rugosidade=0.55), Mostrador=dict(cor=srgb('#0c0d0e'), rugosidade=0.4),
        Mostrador_Fundo=dict(cor=srgb('#17181a'), rugosidade=0.6), Marcacao=dict(cor=srgb('#e6e6e2'), rugosidade=0.6),
        Ponteiro=dict(cor=srgb('#e0451c'), rugosidade=0.5), Aviso_Verde=dict(cor=srgb('#1d6b38'), rugosidade=0.4),
        Aviso_Vermelho=dict(cor=srgb('#8a1712'), rugosidade=0.4),
    )
    I['M'].update({k: M(k, **kw) for k, kw in interior.items()}, Pintura=out['Pintura'], Espelho=out['cromo'], Fundo_Preto=out['fundo'])
    # textura da pintura: vermelho vira branco, as faixas continuam pretas; relevos das outras peças não fazem falta
    for m in bpy.data.materials:
        if not m.node_tree: continue
        for n in list(m.node_tree.nodes):
            if n.type == 'NORMAL_MAP' and m.name != 'Pneu':
                m.node_tree.nodes.remove(n)
    im = next(n.image for n in out['Pintura'].node_tree.nodes if n.type == 'TEX_IMAGE' and any(l.to_socket.name in ('Base Color', 'A', 'Color') for l in n.outputs[0].links))
    px = np.array(im.pixels[:]).reshape(-1, 4)
    claro = np.clip(px[:, 0] / np.median(px[:, 0]), 0, 1)
    px[:, :3] = claro[:, None]
    im.pixels = px.reshape(-1).tolist()
    im.name = 'Faixas_Laterais'
    im.pack()
    return out


def regra(o, m, mn, mx):
    c = (mn + mx) / 2; sz = mx - mn; s = 1 if c[0] > 0 else -1; ax = abs(c[0])
    dentro = min(abs(mn[0]), abs(mx[0])) if mn[0] * mx[0] > 0 else 0
    entre = lambda a, b: mn[1] >= a and mx[1] <= b
    if m == 'VOID':                                             # silhueta: bancos, volante e painel dão lugar aos novos
        if entre(-0.86, 1.36) and mn[2] < 0.86 and mx[2] > 0.215: return '-'
        if entre(-0.50, 0.70) and mn[2] > 0.7 and mx[2] < 1.1: return '-'
        if sz[0] > 1.4 and 0.55 < mx[2] < 0.7 and mn[2] < 0.25: return '-'          # caixas de roda de um lado ao outro do carro
        if sz[0] > 1.2 and sz[1] > 1.5 and mn[2] > 0.8: return '-'
        if (sz[0] < 0.01 and sz[1] > 2) or (entre(-0.70, -0.45) and mn[2] > 0.86): return '-'     # plano solto no meio do carro e contorno do painel
        if entre(-1.10, -0.93) and mn[2] > 0.85: return 'Capo_Frestas'
        if mn[2] > 1.15 or (mn[2] > 0.85 and mx[2] > 1.2): return 'Fixo_Forro_Teto'
        return ''
    if o.name in PARA_CHOQUE: return PARA_CHOQUE[o.name]
    if m == 'XR3_plastic' and dentro > 0.6 and entre(-0.70, 0.49) and mn[2] > 0.8 and mx[2] < 1.02: return 'Retrovisor_' + LADO_M[s]
    if m == 'XR3_chrome' and dentro > 0.7 and mn[2] > 0.8 and mx[2] < 1.02: return 'Retrovisor_' + LADO_M[s]
    if m == 'GLASS_shader':
        return 'Vidro_Porta_' + LADO[s] if dentro > 0.5 and entre(-0.66, 0.46) else ''
    if m in ('XR3_plastic', 'XR3_metal') and dentro > 0.5 and entre(-0.70, 0.495) and 0.6 < mn[2]: return 'Porta_%s_Borracha' % LADO[s]
    if m == 'material':
        if dentro > 0.64 and entre(-0.725, 0.545) and mx[2] < 0.90 and mn[2] > 0.2 and sz[1] > 0.02 and not (mx[1] < -0.66 and sz[1] < 0.05): return 'Porta_' + LADO[s]
        if entre(-1.94, -0.86) and mn[2] > 0.66 and mx[2] > 0.72 and max(abs(mn[0]), abs(mx[0])) < 0.676: return 'Capo'
        if dentro > 0.6 and entre(-1.90, -0.62): return 'Paralama_' + LADO_M[s]
        if mx[1] < -1.80 and mx[2] < 0.56: return 'Para_Choque_Dianteiro'
        if mn[1] > 1.86 and mx[2] < 0.56: return 'Para_Choque_Traseiro'
        if mn[1] > 1.68 and ax < 0.6 and mx[2] < 0.93: return 'Tampa_Porta_Malas'
        if mx[2] > 1.2: return 'Teto'
        return 'Carroceria'
    return ''


# para-choques: a peça plástica e a faixa pintada vêm em objetos próprios
PARA_CHOQUE = {'Object_6': 'Para_Choque_Dianteiro', 'Object_7': 'Para_Choque_Dianteiro', 'Object_12': 'Para_Choque_Dianteiro',
               'Object_9': 'Para_Choque_Traseiro', 'Object_10': 'Para_Choque_Traseiro'}


def run(exportar=True):
    objs = C['importar'](SRC, Matrix.Translation((0, 0, -0.0035)))
    mat = lambda o: o.data.materials[0].name if o.data.materials and o.data.materials[0] else ''
    pecas = {}
    rodas = {}
    for o in objs:
        C['uv_unico'](o.data)
    # ---- rodas: cada eixo vem inteiro, corta pelo lado
    for o in [o for o in objs if o.name in ('Object_55', 'Object_56', 'Object_57', 'Object_59', 'Object_60', 'Object_61')]:
        cen = C['centros'](o.data)
        rot = np.array(['Roda_' + CANTO(1 if x > 0 else -1, 1 if y > 0 else -1) for x, y, _ in cen], dtype=object)
        for nome, me in C['separar'](o, rot).items():
            pecas.setdefault(nome, []).append(me)
            if mat(o) == 'XR3_tire':
                P = C['coords'](me)
                a, b = P.min(0), P.max(0)
                rodas[nome] = dict(c=(a + b) / 2, r=(b[2] - a[2]) / 2, larg=b[0] - a[0])
        bpy.data.objects.remove(o)
    for o in [o for o in bpy.data.objects if o.type == 'MESH']:
        rot = np.full(len(o.data.polygons), '', dtype=object)
        m = mat(o)
        for fidx, mn, mx in C['ilhas'](o.data):
            rot[fidx] = regra(o, m, mn, mx)
        for nome, me in C['separar'](o, rot).items():
            if nome != '-':
                pecas.setdefault(nome, []).append(me)
        if not len(o.data.polygons):
            bpy.data.objects.remove(o)
    materiais()
    for me in pecas['Fixo_Forro_Teto']:
        me.materials[0] = I['M']['Forro_Teto']

    # ---- interior novo
    aro, base = I['volante'](VOLANTE, INCLINACAO)
    pecas['Volante'] = aro
    for s in (1, -1):
        pecas['Forro_Porta_' + LADO[s]] = I['forro_porta'](s)
    pecas['Fixo_Interior'] = I['banco'](I['XM']) + I['banco'](-I['XM']) + I['traseiro']() + I['painel']() + I['coluna'](VOLANTE, INCLINACAO) + I['teto']() + I['assoalho']()
    for nome, w in rodas.items():
        pecas['Fixo_Interior'] += I['caixa_de_roda'](w['c'], w['r'] + 0.045, nome.startswith('Roda_Traseira'))

    # batentes e soleiras na cor do carro: pintam junto com a carroceria
    da_cor = [me for me in pecas['Fixo_Interior'] if me.materials[0] == I['M']['Pintura']]
    pecas['Fixo_Interior'] = [me for me in pecas['Fixo_Interior'] if me not in da_cor]
    pecas['Carroceria'] += da_cor
    novos = {nome: C['montar'](nome, lista) for nome, lista in pecas.items()}
    for o in [o for o in bpy.data.objects if o.type == 'MESH' and o.name not in novos]:
        C['renomear'](o, 'Fixo_%s_%s' % (mat(o), o.name))
    fixos = [o for o in bpy.data.objects if o.type == 'MESH' and o.name not in novos]
    grupos = {}
    for o in fixos:
        grupos.setdefault(mat(o), []).append(o.data)
        bpy.data.objects.remove(o)
    for m, lista in grupos.items():
        novos['Fixo_' + m] = C['montar']('Fixo_' + m, lista)
    C['sem_transmissao']()
    C['alfa_recortado']()
    C['texturas_ate'](1024)

    for nome, w in rodas.items():
        C['origem'](novos[nome], Vector(w['c'].tolist()))
    C['origem'](novos['Volante'], Vector(VOLANTE), base)
    print('triangulos', C['triangulos'](), 'interior', C['triangulos']([novos['Fixo_Interior']]))
    print('pecas', sorted((n, len(o.data.polygons)) for n, o in novos.items()))
    info = relatorio(novos, rodas)
    if exportar:
        print('glb', C['exportar'](OUT))
        bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)
    return info


def relatorio(novos, rodas):
    g = C['gltf']
    porta = C['coords'](novos['Porta_Esquerda'].data)
    faixa = porta[(porta[:, 2] > 0.5) & (porta[:, 2] < 0.85)]
    i = np.argmin(faixa[:, 1])
    fl = rodas['Roda_Dianteira_Esquerda']; rl = rodas['Roda_Traseira_Esquerda']
    farol = C['coords'](novos['Fixo_Lente_Farol'].data); farol = farol[farol[:, 0] > 0.36]
    mn, mx = C['caixa_de']([o for o in bpy.data.objects if 'chrome' not in o.name])
    corpo = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('Roda_')]
    info = dict(
        dobradica=g((faixa[i, 0] - 0.03, faixa[i, 1] + 0.03, 0)), roda_dianteira=g(fl['c']), roda_traseira=g(rl['c']),
        raio=round(float(fl['r']), 3), raio_traseira=round(float(rl['r']), 3), larg=round(float(fl['larg']), 3),
        entre_eixos=round(float(rl['c'][1] - fl['c'][1]), 3), farol=g((farol.min(0) + farol.max(0)) / 2), caixa=[g(mn), g(mx)],
        folga_dianteira=C['folga_paralama'](fl['c'], corpo, fl['r'], fl['larg'] / 2),
        folga_traseira=C['folga_paralama'](rl['c'], corpo, rl['r'], rl['larg'] / 2),
    )
    for k, val in info.items():
        print(k, val)
    return info


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    run(exportar='--sem-exportar' not in args)
