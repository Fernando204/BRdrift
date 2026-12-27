"""Calcula os cortes de cada trailer na batida da música: python tempos.py <pasta dos WAV> <pasta de saída> (grava tempos.json).

Um corte é { cena: pasta dos quadros, inicio, fim, de: quadro inicial da cena }. Os tempos são em quadros do vídeo.
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
WAV, OUT = sys.argv[1:3]
R = json.load(open(os.path.join(HERE, 'roteiro.json'), encoding='utf8')); FPS = R['fps']
M = json.load(open(os.path.join(WAV, 'marcas.json')))
CARS = {'circuito': ('gol_g5', 'escort_xr3'), 'ilha': ('chevette', 'saveiro'), 'autodromo': ('porsche', 'civic_type_r'), 'inferno': ('mustang', 'astra'),
        'orbita': ('civic', 'mustang_rtr'), 'neon': ('golf_gti', 'civic_type_r'), 'show': ('chevette', 'actros'), 'sakura': ('mustang_rtr', 'porsche')}
AIR, CAR = 156, 105                                      # quadros gravados de cada cena
os.makedirs(OUT, exist_ok=True)
out = {}
for id_, (a, b) in CARS.items():
    m = M[id_]; beat = m['bar'] / 4; T = lambda beats: round(beats * beat * FPS)
    air = max(4, int(AIR / FPS / beat) // 4 * 4)         # compassos inteiros de tomada aérea antes de a música abrir
    each = int((CAR - 2) / FPS / beat)                   # batidas de cada tomada de carro
    cuts, beats = [dict(cena=f'{id_}/aerea', inicio=0, fim=T(air), de=0)], air
    for c in (a, b):
        for k in range(3):
            cuts.append(dict(cena=f'{id_}/{c}_{k}', inicio=T(beats), fim=T(beats + each), de=0, carro=c if k == 0 else None)); beats += each
    end = T(beats); total = end + 105
    out[f'pista_{id_}'] = dict(total=total, final=end, cortes=cuts, legendas=[dict(arte='pista_' + id_, inicio=8, fim=T(air) - 2)],
                               flashes=[T(air)], musica=[dict(id=id_, compasso=m['drop'] - air / 4, inicio=0, quadros=total, fade=2.6)])

# trailer geral: abre na subida do Casa Cheia e passa por todas as pistas, cada uma com a sua música desde a abertura dela
cuts, songs, caps, flashes = [], [], [], []
bar = M['show']['bar'] * FPS
t, ordem = 0, R['ordem']
for i, id_ in enumerate(ordem):                          # abertura: meio compasso de cada pista
    a, b = round(i * bar / 2), round((i + 1) * bar / 2)
    cuts.append(dict(cena=f'{id_}/aerea', inicio=a, fim=b, de=70))
caps += [dict(arte='texto_pistas', inicio=4, fim=round(bar * 1.25)), dict(arte='texto_carros', inicio=round(bar * 1.35), fim=round(bar * 2.6)), dict(arte='texto_musicas', inicio=round(bar * 2.7), fim=round(bar * 3.95))]
songs.append(dict(id='show', compasso=12, inicio=0, quadros=round(bar * 4), fade=0.01))
t = round(bar * 4)
for id_ in ordem:
    m = M[id_]; beat = m['bar'] / 4 * FPS; a, b = CARS[id_]
    bars = max(4, round(8.2 * FPS / (beat * 4)))         # ~8 s por pista, em compassos inteiros
    total = bars * 4; shots = [(f'{id_}/aerea', None, 10), (f'{id_}/{a}_0', a, 4), (f'{id_}/{a}_1', None, 16), (f'{id_}/{b}_1', b, 16), (f'{id_}/{b}_2', None, 4)]
    q = total // 5; sizes = [q + (1 if k < total - q * 5 else 0) for k in range(5)]
    at = 0
    for (cena, car, de), n in zip(shots, sizes):
        i0, i1 = t + round(at * beat), t + round((at + n) * beat); at += n
        cuts.append(dict(cena=cena, inicio=i0, fim=i1, de=min(de, (AIR if 'aerea' in cena else CAR) - (i1 - i0)), carro=car))
    end = t + round(total * beat)
    caps.append(dict(arte='pista_' + id_, inicio=t + 3, fim=t + round((sizes[0] + sizes[1] * 0.0) * beat) - 1))
    songs.append(dict(id=id_, compasso=m['drop'], inicio=t, quadros=end - t, fade=0.03)); flashes.append(t)
    t = end
songs[-1]['quadros'] += 135; songs[-1]['fade'] = 3.2
out['geral'] = dict(total=t + 135, final=t, cortes=cuts, legendas=caps, flashes=flashes, musica=songs)
for k, v in out.items():
    bad = [c for c in v['cortes'] if c['de'] < 0 or c['fim'] - c['inicio'] + c['de'] > (AIR if 'aerea' in c['cena'] else CAR)]
    print(f"{k:16} {v['total'] / FPS:5.1f} s  {len(v['cortes'])} cortes", 'FORA DO GRAVADO: ' + str(bad) if bad else '')
json.dump(out, open(os.path.join(OUT, 'tempos.json'), 'w'), indent=1)
