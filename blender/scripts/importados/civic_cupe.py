# Honda Civic (6ª geração) cupê 1996 — prepara o modelo do Sketchfab para o jogo.
#
# Fonte: "Honda Civic (Mk6) coupe 1996", de Nieve5677 (CC-BY-4.0)
#        https://sketchfab.com/3d-models/honda-civic-mk6-coupe-1996-1860f7cc43544306a4148ba5953cfac4
#
# O arquivo original vem em centímetros, deitado e com as peças fundidas por material. Aqui ele é
# posto em metros e de pé, e as partes soltas de cada material são distribuídas nas peças que o jogo
# usa: rodas, volante, portas (com vidro, borrachas, forro e retrovisor), capô, para-lamas, para-choques,
# teto, tampa do porta-malas e lentes das luzes. A carcaça do retrovisor direito, que falta no
# original, é o espelho da esquerda. Pneus e rodas são simplificados (o original tem 580 mil triângulos).
#
# Uso (Blender): ns = {'__file__': r'<repo>/blender/scripts/importados/civic_cupe.py'}
#                exec(open(ns['__file__'], encoding='utf-8').read(), ns); ns['run']()
import bpy, math, os
import numpy as np
from mathutils import Matrix, Vector

C = {}
exec(open(os.path.join(os.path.dirname(__file__), 'comum.py'), encoding='utf-8').read(), C)
SRC = os.path.join(C['REPO'], 'modelos carros 3d', 'honda_civic_mk6_coupe_1996.glb')
OUT = os.path.join(C['REPO'], 'blender', 'export', 'civic_cupe.glb')
BLEND = os.path.join(C['REPO'], 'blender', 'civic_cupe.blend')
LADO = {1: 'Esquerda', -1: 'Direita'}          # +X = esquerda do carro (motorista)
LADO_M = {1: 'Esquerdo', -1: 'Direito'}


def materiais():
    M = C['material']
    ren = {}
    def r(antigo, novo, **kw):
        m = bpy.data.materials.get(antigo)
        if m is not None:
            m.name = novo
        ren[antigo] = M(novo, **kw)
    srgb = lambda h: tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))
    r('carpaint', 'Pintura_Civic', cor=srgb('#e9e9e5'), metal=0.0, rugosidade=0.32, clearcoat=1.0)
    r('black', 'Plastico_Preto', cor=(0.018, 0.018, 0.019), rugosidade=0.6)
    r('chrome', 'Cromado', cor=(0.85, 0.85, 0.86), metal=1.0, rugosidade=0.12)
    r('tire', 'Pneu', cor=(0.022, 0.022, 0.024), rugosidade=0.88)
    r('material', 'Roda_Liga', cor=(0.62, 0.63, 0.65), metal=0.85, rugosidade=0.28)
    r('brakedisk', 'Disco_Freio', cor=(0.35, 0.35, 0.36), metal=0.9, rugosidade=0.45)
    r('interior', 'Interior', cor=(0.16, 0.165, 0.17), rugosidade=0.85)
    r('mirror', 'Espelho', cor=(0.9, 0.9, 0.9), metal=1.0, rugosidade=0.04)
    r('clearglass', 'Vidro_Lente', cor=(0.85, 0.85, 0.85), rugosidade=0.05, alfa=0.25)
    r('redglass', 'Lente_Vermelha', cor=(0.45, 0.01, 0.01), rugosidade=0.15, alfa=0.85)
    r('windowglass', 'Vidro', cor=(0.06, 0.1, 0.09), rugosidade=0.03, alfa=0.3)
    r('Material__1', 'Placa_Fundo'); r('Material__2', 'Placa_Letras'); r('Material__3', 'Placa_Azul'); r('Material__4', 'Placa_Estrelas')
    ren['farol'] = M('Lente_Farol', cor=(0.9, 0.9, 0.9), rugosidade=0.05, alfa=0.35)
    ren['re'] = M('Lente_Re_Branca', cor=(0.85, 0.85, 0.85), rugosidade=0.25)
    ren['seta'] = M('Lente_Ambar', cor=(0.95, 0.42, 0.02), rugosidade=0.25)
    return ren


def run(exportar=True):
    objs = C['importar'](SRC, Matrix.Rotation(-math.pi / 2, 4, 'X') @ Matrix.Scale(0.01, 4))
    mat = lambda o: o.data.materials[0].name
    # ---- pneus e rodas mais leves antes de separar (o resto fica como veio)
    for o in objs:
        if mat(o) == 'tire': C['dizimar'](o, 0.2)
        elif mat(o) == 'material': C['dizimar'](o, 0.35)
    # ---- centro das rodas: média dos pneus de cada canto
    cantos = {}
    for o in objs:
        if mat(o) != 'tire': continue
        p = C['coords'](o.data); c = (p.min(0) + p.max(0)) / 2
        cantos.setdefault((int(np.sign(c[0])), int(np.sign(c[1]))), []).append((p.min(0), p.max(0)))
    rodas = {}
    for (sx, sy), boxes in cantos.items():
        mn = np.min([b[0] for b in boxes], 0); mx = np.max([b[1] for b in boxes], 0)
        nome = 'Roda_%s_%s' % ('Dianteira' if sy < 0 else 'Traseira', LADO[sx])
        rodas[nome] = dict(c=(mn + mx) / 2, r=(mx[2] - mn[2]) / 2, larg=mx[0] - mn[0])
    def roda_de(mn, mx):
        c = (mn + mx) / 2
        for nome, w in rodas.items():
            W = w['c']
            if abs(c[0]) > 0.6 and abs(c[0] - W[0]) < 0.16 and mn[1] > W[1] - w['r'] - 0.02 and mx[1] < W[1] + w['r'] + 0.02 \
                    and mn[2] > -0.02 and mx[2] < 2 * w['r'] + 0.02:
                return nome
        return ''

    def regra(m, nf, mn, mx):
        c = (mn + mx) / 2; sz = mx - mn; s = 1 if c[0] > 0 else -1
        if m in ('Disco_Freio', 'brakedisk', 'tire', 'material', 'black', 'chrome', 'carpaint'):
            w = roda_de(mn, mx)
            if w: return w
        if m == 'carpaint':
            if nf > 15000 and mn[1] < -2.2: return 'Para_Choque_Dianteiro'
            if mn[1] > 1.4 and mx[2] < 0.7 and mn[2] < 0.35: return 'Para_Choque_Traseiro'
            if mn[1] < -1.8 and mx[1] < -0.8 and abs(c[0]) > 0.75 and nf > 5000: return 'Paralama_' + LADO_M[s]
            if mn[1] > -0.9 and mx[1] < 0.47 and abs(c[0]) > 0.78 and mn[2] < 0.35: return 'Porta_' + LADO[s]
            if abs(c[0]) > 0.85 and 0.1 < c[1] < 0.35 and 0.74 < c[2] < 0.87: return 'Porta_' + LADO[s]          # maçaneta e fechadura
            if abs(c[0]) > 0.78 and -0.85 < c[1] < -0.77 and 0.86 < c[2] < 0.9: return 'Porta_' + LADO[s]       # base do retrovisor
            if c[0] > 0.74 and -0.82 < c[1] < -0.5 and c[2] > 0.9: return 'Retrovisor_Esquerdo_Carcaca'
            if mn[1] > 1.6 and mn[2] > 0.66 and abs(c[0]) < 0.1 and sz[0] > 0.7: return 'Tampa_Porta_Malas'
            if mn[2] > 1.3: return 'Teto'
            if mn[1] < -1.9 and mx[1] < -0.9 and mn[2] > 0.7 and sz[0] > 1.4 and sz[1] > 0.8: return 'Capo'
            return 'Carroceria'
        if m == 'windowglass' and abs(c[0]) > 0.55 and mn[1] > -0.8 and mx[1] < 0.5 and mn[2] > 0.85:
            return 'Vidro_Porta_' + LADO[s]
        if m == 'black' and mn[1] > -0.9 and mx[1] < 0.47:
            if abs(c[0]) > 0.85 and 0.48 < c[2] < 0.58: return 'Porta_%s_Borracha' % LADO[s]                 # friso lateral
            if abs(c[0]) > 0.55 and mn[2] > 0.85: return 'Porta_%s_Borracha' % LADO[s]                       # moldura e borracha do vidro
        if m == 'mirror' and abs(c[0]) > 0.8: return 'Retrovisor_%s_Espelho' % LADO_M[s]
        if m == 'interior' and mn[0] > 0.2 and mx[0] < 0.6 and mn[1] > -0.5 and mx[1] < -0.33 and mn[2] > 0.7: return 'Volante'
        if m == 'clearglass' and mx[1] < -1.7: return 'Farol'
        return ''

    pecas = {}
    for o in list(objs):
        m = mat(o)
        rot = np.full(len(o.data.polygons), '', dtype=object)
        for fidx, mn, mx in C['ilhas'](o.data):
            rot[fidx] = regra(m, len(fidx), mn, mx)
        cen = C['centros'](o.data)
        if m == 'interior':          # forro das portas (parte de uma peça que atravessa o carro)
            sel = (np.abs(cen[:, 0]) > 0.62) & (cen[:, 1] > -0.88) & (cen[:, 1] < 0.45) & (cen[:, 2] > 0.3) & (rot == '')
            rot[sel] = np.where(cen[sel, 0] > 0, 'Forro_Porta_Esquerda', 'Forro_Porta_Direita')
        if m == 'chrome':            # metade de baixo das lanternas: ré (parte da tampa) e seta (parte de fora)
            sel = (cen[:, 1] > 1.88) & (cen[:, 2] > 0.73) & (cen[:, 2] < 0.815) & (np.abs(cen[:, 0]) > 0.37) & (rot == '')
            rot[sel] = np.where(np.abs(cen[sel, 0]) < 0.64, 'Luz_Re', 'Seta_Traseira')
        if m == 'clearglass':        # seta dianteira: canto de fora do farol (lâmpada âmbar atrás da lente)
            sel = (rot == 'Farol') & (np.abs(cen[:, 0]) > 0.765)
            rot[sel] = 'Seta_Dianteira'
        for nome, me in C['separar'](o, rot).items():
            pecas.setdefault(nome, []).append(me)
        if not len(o.data.polygons):
            bpy.data.objects.remove(o)

    ren = materiais()
    for nome, troca in (('Farol', ren['farol']), ('Luz_Re', ren['re']), ('Seta_Traseira', ren['seta']), ('Seta_Dianteira', ren['seta'])):
        for me in pecas.get(nome, []):
            me.materials[0] = troca
    pecas['Retrovisor_Direito_Carcaca'] = [C['espelhar_x'](me, 'Retrovisor_Direito_Carcaca') for me in pecas['Retrovisor_Esquerdo_Carcaca']]

    novos = {nome: C['montar'](nome, lista) for nome, lista in pecas.items()}
    # o que sobrou de cada material: nomes legíveis (o jogo funde as peças fixas por material)
    sobras = {}
    for o in sorted([o for o in bpy.data.objects if o.type == 'MESH' and o.name not in novos], key=lambda o: o.name):
        m = o.data.materials[0].name
        sobras[m] = sobras.get(m, 0) + 1
        C['renomear'](o, 'Fixo_%s_%d' % (m, sobras[m]))
    # ---- peças grandes e fixas mais leves (as lentes e a pintura das peças pintáveis ficam como vieram)
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name.startswith('Fixo_') and len(o.data.polygons) > 6000 \
                and not o.name.startswith(('Fixo_Lente', 'Fixo_Vidro')):
            C['dizimar'](o, 0.5)
    for nome in ('Carroceria', 'Para_Choque_Dianteiro', 'Para_Choque_Traseiro'):
        C['dizimar'](novos[nome], 0.6)

    # ---- rodas: origem no centro do eixo; a parte pintada de dentro do aro fica com a cor da roda
    for nome, w in rodas.items():
        o = novos[nome]
        C['trocar_material'](o, 'Pintura_Civic', bpy.data.materials['Roda_Liga'])
        C['origem'](o, Vector((w['c'][0], w['c'][1], w['r'])))
    # ---- volante: origem no centro, eixo Z na coluna
    v = novos['Volante']
    base, centro = C['base_volante'](C['coords'](v.data))
    C['origem'](v, centro, base)
    print('triangulos', C['triangulos']())
    info = relatorio(novos, rodas)
    if exportar:
        os.makedirs(os.path.dirname(OUT), exist_ok=True)
        print('glb', C['exportar'](OUT))
        bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)
    return info


def relatorio(novos, rodas):
    """Números para o vehicles.config.js, já no referencial do jogo."""
    g = C['gltf']
    porta = C['coords'](novos['Porta_Esquerda'].data)
    faixa = porta[(porta[:, 2] > 0.55) & (porta[:, 2] < 0.85)]
    i = np.argmin(faixa[:, 1])
    dobradica = Vector((faixa[i, 0] - 0.03, faixa[i, 1] + 0.03, 0))
    fl = rodas['Roda_Dianteira_Esquerda']; rl = rodas['Roda_Traseira_Esquerda']
    farol = C['coords'](novos['Farol'].data); farol = farol[farol[:, 0] > 0]
    tudo = np.vstack([C['coords'](o.data) @ np.array(o.matrix_world.to_3x3()).T + np.array(o.matrix_world.translation)
                      for o in bpy.data.objects if o.type == 'MESH'])
    info = dict(
        dobradica=g(dobradica), porta_y=[round(float(-porta[:, 1].max()), 3), round(float(-porta[:, 1].min()), 3)],
        roda_dianteira=g(fl['c']), roda_traseira=g(rl['c']), raio=round(float(fl['r']), 3),
        entre_eixos=round(float(rl['c'][1] - fl['c'][1]), 3), bitola=round(float(2 * fl['c'][0]), 3),
        farol=g((farol.min(0) + farol.max(0)) / 2), volante=g(novos['Volante'].matrix_world.translation),
        caixa=[g(tudo.min(0)), g(tudo.max(0))],
    )
    for k, val in info.items():
        print(k, val)
    return info
