"""Relevo real de Salto de Pirapora: gera o heightmap do mapa a partir de modelos digitais de elevação.

Entrada (data/dem/, fora do git; baixe com --baixar, ~54 MB):
  - Copernicus DEM GLO-30 (tile S24 W048, GeoTIFF COG, 2011-2015, 1"): fonte mais recente
  - SRTM 1" (tile S24W048.hgt.gz, missão de fev/2000, dos terrain tiles públicos da AWS): conferência e fusão
  - o mapa já gerado (assets/maps/salto_de_pirapora/salto_de_pirapora.json): ruas, lotes e praças

Etapas (ver docs/terreno/01-etapa-0-dados-do-relevo.md):
  1. lê os dois DEMs na janela do mapa (leitores próprios: sem GDAL nem bibliotecas novas)
  2. funde: média onde concordam (|dif| <= 15 m); onde divergem, a MENOR das duas: o Copernicus (X-band, 2011-15)
     fica mais alto sobre os plantios de eucalipto feitos depois de 2000 (mede a copa) e mais baixo onde a cava se
     aprofundou; nos dois casos a superfície mais baixa é a mais perto do chão de hoje (conferido em imagem de satélite)
  3. limpa o modelo de superfície (abertura morfológica de 3x3 px tira telhados e copas de até ~90 m, no
     máximo 8 m) e suaviza (gaussiana de 1 px, ~30 m)
  4. amostra a grade do jogo (4 m, +-3300 m) com a MESMA projeção de tools/gerar_cidade.py (bicúbica)
  5. condiciona as ruas: perfil longitudinal suavizado por tipo de via, rampa máxima por tipo, cota única por
     cruzamento e platô plano (rampa <= 3%) em volta dele; seção transversal plana
  6. grava as ruas na grade (leito + taludes de corte 1:1,5 e aterro 1:2 até o terreno natural), os platôs dos
     lotes (cota da calçada em frente) e as praças (plano com rampa <= 5%)
  7. verifica os critérios da etapa 0 e escreve o heightmap, os metadados e as imagens de conferência

Saídas:
  assets/maps/salto_de_pirapora/salto_de_pirapora.terrain.bin   grades fina (4 m) e grossa (32 m, horizonte),
                                                                 int16 em cm, diferença ao vizinho da linha, zlib
  assets/maps/salto_de_pirapora/salto_de_pirapora.terrain.json  metadados, cota de cada lote, muros, verificação
  docs/terreno/                                                  imagens de conferência e resultados

O jogo ainda NÃO carrega estes arquivos (etapa 1). y do jogo = altitude - datum (o Calçadão fica em y = 0).

Uso:  python tools/gerar_terreno.py [--baixar] [--sem-imagens]
Dados de elevação: Copernicus DEM (ESA/Airbus, programa Copernicus) e SRTM (NASA/USGS).
"""
import gzip
import json
import math
import struct
import sys
import time
import urllib.request
import zlib
from pathlib import Path

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

RAIZ = Path(__file__).resolve().parent.parent
DEM = RAIZ / "data" / "dem"
COP = DEM / "copernicus" / "Copernicus_DSM_COG_10_S24_00_W048_00_DEM.tif"
SRTM = DEM / "srtm" / "S24W048.hgt.gz"
URLS = {
    COP: "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S24_00_W048_00_DEM/"
         "Copernicus_DSM_COG_10_S24_00_W048_00_DEM.tif",
    SRTM: "https://s3.amazonaws.com/elevation-tiles-prod/skadi/S24/S24W048.hgt.gz",
}
MAPA = RAIZ / "assets" / "maps" / "salto_de_pirapora" / "salto_de_pirapora.json"
SAIDA_BIN = MAPA.with_name("salto_de_pirapora.terrain.bin")
SAIDA_JSON = MAPA.with_name("salto_de_pirapora.terrain.json")
DOCS = RAIZ / "docs" / "terreno"

# projeção do mapa: IGUAL à de tools/gerar_cidade.py (não trocar por UTM: o relevo sairia até ~6 m das ruas)
LON0, LAT0 = -47.5745, -23.6470
KX = 111320 * math.cos(math.radians(LAT0))
KZ = 110540

# grades: fina (física e malha perto) e grossa (horizonte, até a borda do gramado)
PASSO, MEIA = 4.0, 3300.0
N = int(round(2 * MEIA / PASSO)) + 1
G_PASSO, G_MEIA = 32.0, 4224.0
GN = int(round(2 * G_MEIA / G_PASSO)) + 1

# tile 1" que cobre a cidade: canto noroeste (-48, -23), 3600 px por grau, pixel = ponto
TILE_LON, TILE_LAT, PX = -48.0, -23.0, 3600

# por tipo de via (códigos de gerar_cidade.TIPOS): suavização do perfil (sigma, m) e rampa máxima
SIGMA = {0: 20, 1: 20, 2: 20, 6: 15, 3: 10, 4: 10, 5: 8, 7: 8}
RAMPA_MAX = {0: .12, 1: .12, 2: .12, 6: .12, 3: .16, 4: .16, 5: .20, 7: .20}
PLATO_FOLGA = 6.0          # raio do platô do cruzamento = meia largura da via mais larga + isto
PLATO_RAMPA = 0.03
TALUDE_CORTE, TALUDE_ATERRO = 1 / 1.5, 1 / 2.0   # inclinação máxima (vertical/horizontal)
ALCANCE_TALUDE = 40.0      # m além do leito em que o talude ainda pode agir
LEITO_FOLGA = 6.0          # m de leito plano além da calçada: toda célula de 4 m que toca a calçada fica plana
MURO = 1.5                 # desnível no limite de um lote a partir do qual entra muro de arrimo
SOB_LOTE = 0.05            # m: o terreno em volta de um lote fica pelo menos isto abaixo do platô (o jogo desenha o piso)
FOLGA_LOTE = 0.02          # m somados à cota final do lote (o arredondamento em cm da grade)
MIOLO_LOTE = 1.5           # m das laterais e do fundo fora da conta da cota final (esquinas com rua íngreme ao lado)
SUBIDA_LOTE = 1.2          # m: o máximo que a cota final passa da cota da calçada em frente
FUSAO_LIMITE = 15.0        # m: acima disso os DEMs "discordam" e vale a menor cota (copa de plantio x cava, ver acima)
ABERTURA_MAX = 8.0         # m: o máximo que a abertura morfológica pode tirar (telhados/copas)

# pontos de conferência (seção 3 do planejamento): nome, x, z (coordenadas do jogo)
PONTOS = [
    ("Topo oeste", -2700, 600), ("Topo oeste 2", -2700, 1200), ("Elevação noroeste", -2000, -400),
    ("Elevação sudeste", 2100, 1500), ("Elevação sul (Jd. Primavera)", 0, 1000), ("Calçadão", 0, 0),
    ("Espigão central", 200, 300), ("Planalto sudoeste (Jd. São Carlos)", -1522, 2340),
    ("Vale do Ourives: Jd. Ana Guilherme", -584, 477), ("Vale do Ourives: Lago dos Ourives", -662, -348),
    ("Vale do Ourives: Jd. Paulistano", -138, -950), ("Vale leste", 1400, -200),
    ("Fundo de vale sul-sudeste", 1000, 800), ("Várzea de confluência", 700, -1000),
    ("Piraporão", -1820, -1819), ("Saída norte do vale", -400, -2500), ("Cava de mineração leste", 2300, 0),
]
# vias da tabela da seção 4 (rampa média medida no SRTM a cada 30 m)
RAMPAS_REF = {
    "Estrada Municipal SLR-403": 3.9, "Rodovia João Leme dos Santos": 4.4, "Estrada Vicinal Mário Leite de Oliveira": 4.6,
    "Estrada Vicinal Roberto Ferraz de Souza": 4.7, "Rodovia João Guimarães": 5.1, "Avenida Pedro Pires de Mello": 3.7,
    "Avenida Lydia David Haddad": 6.3, "Rua Vicente Marcello dos Santos": 5.1, "Rua Capitão Jesuíno Cerqueira César": 5.4,
    "Rua Francisco de Barros Leite": 2.4,
}


def log(msg):
    print(msg, flush=True)


def lonlat(x, z):
    return LON0 + x / KX, LAT0 - z / KZ


# ============================================================================ leitura dos DEMs
def baixar():
    for destino, url in URLS.items():
        if destino.exists():
            log(f"já existe: {destino.relative_to(RAIZ)}")
            continue
        destino.parent.mkdir(parents=True, exist_ok=True)
        log(f"baixando {url}")
        urllib.request.urlretrieve(url, destino)


def janela_px(meia):
    """Linhas e colunas do tile (com folga) que cobrem um quadrado de lado 2*meia em volta da origem."""
    lo0, la1 = lonlat(-meia - 300, -meia - 300)
    lo1, la0 = lonlat(meia + 300, meia + 300)
    r0, r1 = int(math.floor((TILE_LAT - la1) * PX)) - 3, int(math.ceil((TILE_LAT - la0) * PX)) + 3
    c0, c1 = int(math.floor((lo0 - TILE_LON) * PX)) - 3, int(math.ceil((lo1 - TILE_LON) * PX)) + 3
    return r0, r1, c0, c1


def ler_geotiff(caminho, r0, r1, c0, c1):
    """Janela [r0:r1, c0:c1] da 1a imagem de um GeoTIFF em blocos (tiles), float32, DEFLATE, preditor 1/2/3."""
    with open(caminho, "rb") as f:
        dados = f.read()
    bo = "<" if dados[:2] == b"II" else ">"
    if struct.unpack(bo + "H", dados[2:4])[0] != 42:
        raise ValueError("TIFF não suportado (BigTIFF?)")
    ifd = struct.unpack(bo + "I", dados[4:8])[0]
    n = struct.unpack(bo + "H", dados[ifd:ifd + 2])[0]
    tam = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8, 16: 8}
    fmt = {3: "H", 4: "I", 11: "f", 12: "d", 16: "Q"}
    tags = {}
    for k in range(n):
        e = ifd + 2 + 12 * k
        tag, typ, cnt = struct.unpack(bo + "HHI", dados[e:e + 8])
        size = tam.get(typ, 1) * cnt
        pos = e + 8 if size <= 4 else struct.unpack(bo + "I", dados[e + 8:e + 12])[0]
        if typ in fmt:
            tags[tag] = struct.unpack(bo + fmt[typ] * cnt, dados[pos:pos + size])
    W, H = tags[256][0], tags[257][0]
    tw, th = tags[322][0], tags[323][0]
    comp, pred, bits = tags[259][0], tags.get(317, (1,))[0], tags[258][0]
    if comp not in (8, 32946) or bits != 32:
        raise ValueError(f"compressão {comp} / {bits} bits não suportada")
    offs, lens = tags[324], tags[325]
    porLinha = (W + tw - 1) // tw
    saida = np.full((r1 - r0, c1 - c0), np.nan, np.float32)
    for ti in range(r0 // th, (r1 - 1) // th + 1):
        for tj in range(c0 // tw, (c1 - 1) // tw + 1):
            k = ti * porLinha + tj
            raw = zlib.decompress(dados[offs[k]:offs[k] + lens[k]])
            if pred == 3:   # preditor de ponto flutuante (TIFF Tech Note 3): bytes em planos, diferença por linha
                b = np.frombuffer(raw, np.uint8).reshape(th, tw * 4)
                b = np.cumsum(b, axis=1, dtype=np.uint8).reshape(th, 4, tw).transpose(0, 2, 1)
                t = np.ascontiguousarray(b).view(">f4").reshape(th, tw).astype(np.float32)
            else:
                t = np.frombuffer(raw, bo + "f4").reshape(th, tw).astype(np.float32)
                if pred == 2:
                    t = np.cumsum(t, axis=1)
            a0, b0 = ti * th, tj * tw
            ra, rb = max(r0, a0), min(r1, a0 + th, H)
            ca, cb = max(c0, b0), min(c1, b0 + tw, W)
            if ra < rb and ca < cb:
                saida[ra - r0:rb - r0, ca - c0:cb - c0] = t[ra - a0:rb - a0, ca - b0:cb - b0]
    return saida


def ler_hgt(caminho, r0, r1, c0, c1):
    """Janela de um tile SRTM .hgt(.gz): int16 big-endian, 3601 x 3601 (1") ou 1201 x 1201 (3")."""
    raw = gzip.decompress(caminho.read_bytes()) if caminho.suffix == ".gz" else caminho.read_bytes()
    lado = int(round(math.sqrt(len(raw) // 2)))
    if lado != PX + 1:
        raise ValueError(f"tile SRTM com {lado} px de lado: esperado 3601 (1 segundo de arco)")
    a = np.frombuffer(raw, ">i2").reshape(lado, lado)[r0:r1, c0:c1].astype(np.float32)
    a[a < -1000] = np.nan                                   # vazio (void) = -32768
    return a


# ============================================================================ fusão, limpeza e amostragem
def preparar_dem(meia):
    r0, r1, c0, c1 = janela_px(meia)
    cop = ler_geotiff(COP, r0, r1, c0, c1)
    srtm = ler_hgt(SRTM, r0, r1, c0, c1)
    dif = cop - srtm
    ok = np.isfinite(dif)
    est = dict(media=float(np.nanmean(dif)), dp=float(np.nanstd(dif)),
               divergentes=float((np.abs(dif[ok]) > FUSAO_LIMITE).mean() * 100), vazios_srtm=int(np.isnan(srtm).sum()))
    fusao = np.where(ok & (np.abs(dif) <= FUSAO_LIMITE), (cop + srtm) / 2, np.fmin(cop, srtm))
    est["cop_mais_alto"] = float((dif[ok] > FUSAO_LIMITE).mean() * 100)
    est["cop_mais_baixo"] = float((dif[ok] < -FUSAO_LIMITE).mean() * 100)
    if np.isnan(fusao).any():                               # vazios nas duas fontes: vizinho mais próximo
        idx = ndimage.distance_transform_edt(np.isnan(fusao), return_distances=False, return_indices=True)
        fusao = fusao[tuple(idx)]
    aberta = ndimage.grey_opening(fusao, size=(3, 3))
    tirado = np.clip(fusao - aberta, 0, ABERTURA_MAX)
    limpo = ndimage.gaussian_filter(fusao - tirado, 1.0)
    est["abertura_media"] = float(tirado.mean())
    est["abertura_p95"] = float(np.percentile(tirado, 95))
    return dict(r0=r0, c0=c0, cop=cop, srtm=srtm, fusao=fusao, limpo=limpo, est=est)


def amostrar(dem, campo, xs, zs, ordem=3):
    """Valor do DEM (na janela) nos pontos do jogo (x, z), pela projeção do mapa."""
    lon, lat = lonlat(np.asarray(xs, float), np.asarray(zs, float))
    linhas = (TILE_LAT - lat) * PX - dem["r0"]
    colunas = (lon - TILE_LON) * PX - dem["c0"]
    return ndimage.map_coordinates(dem[campo], [linhas, colunas], order=ordem, mode="nearest")


def grade(meia, passo):
    c = np.linspace(-meia, meia, int(round(2 * meia / passo)) + 1)
    X, Z = np.meshgrid(c, c)                                # linha = z (norte -> sul), coluna = x (oeste -> leste)
    return c, X, Z


def bilinear(G, x, z, meia=MEIA, passo=PASSO):
    escalar = np.ndim(x) == 0
    fx = (np.atleast_1d(np.asarray(x, float)) + meia) / passo
    fz = (np.atleast_1d(np.asarray(z, float)) + meia) / passo
    v = ndimage.map_coordinates(G, [fz, fx], order=1, mode="nearest")
    return float(v[0]) if escalar else v


# ============================================================================ ruas
def ler_ruas(D):
    ruas = []
    for i, r in enumerate(D["ruas"]):
        P = np.array(r[2:], float).reshape(-1, 2) / 10
        vias = D.get("vias") or []
        urbana = bool(vias[i * 2 + 1]) if len(vias) > i * 2 + 1 else True
        ruas.append(dict(i=i, c=r[0], n=D["nomes"][r[1]], P=P, urbana=urbana))
    return ruas


def densificar(P, passo):
    """Polilinha reamostrada com espaçamento uniforme <= passo (inclui as pontas); devolve pontos e distância s."""
    seg = np.hypot(*np.diff(P, axis=0).T)
    s = np.r_[0, np.cumsum(seg)]
    L = s[-1]
    m = max(1, int(math.ceil(L / passo)))
    t = np.linspace(0, L, m + 1)
    return np.c_[np.interp(t, s, P[:, 0]), np.interp(t, s, P[:, 1])], t


def condicionar_ruas(ruas, T, larguras):
    """Perfis condicionados (cota por amostra a cada <= 4 m) e cotas/planos dos cruzamentos."""
    chave = lambda p: (int(round(p[0] * 10)), int(round(p[1] * 10)))      # igual a RoadNetwork (decímetro)
    nos = {}
    for r in ruas:
        Q, s = densificar(r["P"], PASSO)
        r["Q"], r["s"] = Q, s
        nat = bilinear(T, Q[:, 0], Q[:, 1])
        sig = SIGMA[r["c"]] / max(1e-6, s[1] - s[0] if len(s) > 1 else 1)
        r["nat"] = nat
        r["h"] = ndimage.gaussian_filter1d(nat, sig, mode="nearest") if len(nat) > 2 else nat.copy()
        for ponta, idx in (("a", 0), ("b", -1)):
            k = chave(Q[idx])
            nos.setdefault(k, dict(p=Q[idx].copy(), inc=[]))["inc"].append((r, ponta))
    # cota e plano de cada nó
    for no in nos.values():
        vals, A, b = [], [], []
        hw = 0.0
        for r, ponta in no["inc"]:
            h, Q, s = r["h"], r["Q"], r["s"]
            hw = max(hw, larguras[r["c"]])
            fim = 0 if ponta == "a" else len(h) - 1
            vals.append(h[fim])
            # direção que sai do nó e rampa nos primeiros ~20 m
            j = min(len(h) - 1, int(round(20 / max(1e-6, s[1] - s[0])))) if len(s) > 1 else 0
            o = j if ponta == "a" else len(h) - 1 - j
            d = Q[o] - Q[fim]
            L = float(np.hypot(*d))
            if L > 1:
                A.append(d / L)
                b.append((h[o] - h[fim]) / L)
        no["H"] = float(np.mean(vals))
        grau = len(no["inc"])
        no["grau"] = grau
        g = np.zeros(2)
        if grau >= 3 and len(A) >= 2:
            g = np.linalg.lstsq(np.array(A), np.array(b), rcond=None)[0]
            m = float(np.hypot(*g))
            if m > PLATO_RAMPA:
                g *= PLATO_RAMPA / m
        no["g"] = g
        no["R"] = hw + PLATO_FOLGA if grau >= 3 else 0.0
        no["Rc"] = hw + 1.0 if grau >= 3 else 0.0           # núcleo: a área do cruzamento em si (sempre no plano)
    # cotas dos nós compatíveis com a rampa máxima de cada via que os liga (relaxação: aproxima as duas pontas)
    arestas = []
    for r in ruas:
        a, b = nos[chave(r["Q"][0])], nos[chave(r["Q"][-1])]
        L = float(r["s"][-1])
        plato = min(L, a["Rc"] + b["Rc"])
        # margem de 15% para a inclinação dos planos dos cruzamentos; núcleos que se encostam ficam na mesma cota
        arestas.append((a, b, 0.85 * RAMPA_MAX[r["c"]] * (L - plato)))
    for _ in range(3000):
        pior = 0.0
        for a, b, folga in arestas:
            exc = abs(a["H"] - b["H"]) - folga
            if exc > 1e-4 and a is not b:
                m = exc / 2 * (1 if a["H"] > b["H"] else -1)
                a["H"] -= m
                b["H"] += m
                pior = max(pior, exc)
        if pior < 1e-3:
            break
    # perfil final de cada via: platôs (planos dos nós) nas pontas, correção suave no meio, rampa máxima
    for r in ruas:
        Q, s, h = r["Q"], r["s"], r["h"].copy()
        L = s[-1]
        na, nb = nos[chave(Q[0])], nos[chave(Q[-1])]
        plano = lambda no: no["H"] + (Q[:, 0] - no["p"][0]) * no["g"][0] + (Q[:, 1] - no["p"][1]) * no["g"][1]
        pa, pb = plano(na), plano(nb)
        gmax = RAMPA_MAX[r["c"]]
        # platôs inteiros; se não houver trecho livre para vencer o desnível entre eles, só os núcleos; se nem assim,
        # a via inteira vira uma rampa reta de um plano ao outro (cruzamentos colados)
        Ra = Rb = None
        for ra, rb in ((na["R"], nb["R"]), (na["Rc"], nb["Rc"])):
            folga = L - ra - rb
            if folga >= 0 and abs(np.interp(ra, s, pa) - np.interp(L - rb, s, pb)) <= 0.9 * gmax * folga:
                Ra, Rb = ra, rb
                break
        if Ra is None:
            em_a = em_b = np.ones(len(s), bool)
        else:
            em_a, em_b = s <= Ra, (L - s) <= Rb
            em_a[0] = em_b[-1] = True
        t = s / max(L, 1e-6)
        alvo = np.where(em_a & em_b, pa * (1 - t) + pb * t, np.where(em_a, pa, pb))   # platôs que se encostam: rampa entre os dois
        fixo = em_a | em_b
        livre = ~fixo
        if livre.any():                                   # correção do perfil livre: diferença nas bordas dos platôs, linear
            idx = np.arange(len(h))
            h = h + np.interp(idx, idx[fixo], (alvo - h)[fixo])
        h[fixo] = alvo[fixo]
        ds = np.diff(s)
        if livre.sum() > 4:                               # concordância vertical (curvas suaves), sem mexer nos platôs
            sm = ndimage.gaussian_filter1d(h, 6 / max(1e-6, ds.mean()), mode="nearest")
            h[livre] = sm[livre]
        for _ in range(8):                                # rampa máxima (passadas para frente e para trás), por último
            for k in range(1, len(h)):
                if not fixo[k]:
                    h[k] = min(max(h[k], h[k - 1] - gmax * ds[k - 1]), h[k - 1] + gmax * ds[k - 1])
            for k in range(len(h) - 2, -1, -1):
                if not fixo[k]:
                    h[k] = min(max(h[k], h[k + 1] - gmax * ds[k]), h[k + 1] + gmax * ds[k])
        r["h"] = h
        r["fixo"] = fixo
    return nos


def projetar(q, hq, pts, k):
    """Distância de cada ponto ao eixo da via e a cota do perfil no ponto projetado (interpolada), a partir da
    amostra mais próxima k: testa os dois segmentos vizinhos dela. Com a cota da amostra (e não a do ponto projetado),
    o leito numa rampa ficava serrilhado (até ±5 cm em 10%), e o asfalto drapeado precisava de triângulos minúsculos."""
    best_d = np.full(len(pts), np.inf)
    best_h = np.zeros(len(pts))
    for a, b in ((np.maximum(k - 1, 0), k), (k, np.minimum(k + 1, len(q) - 1))):
        A, B = q[a], q[b]
        D = B - A
        L2 = (D * D).sum(1)
        t = np.where(L2 > 0, ((pts - A) * D).sum(1) / np.where(L2 > 0, L2, 1), 0)
        t = np.clip(t, 0, 1)
        dist = np.hypot(*(pts - A - D * t[:, None]).T)
        h = hq[a] + (hq[b] - hq[a]) * t
        melhor = dist < best_d
        best_d[melhor], best_h[melhor] = dist[melhor], h[melhor]
    return best_d, best_h


def gravar_ruas(ruas, T, larguras, calcadas, c):
    """Leito das ruas (cota do perfil no ponto projetado no eixo, seção plana) e envelope dos taludes até o terreno
    natural. Onde os leitos de vias diferentes se sobrepõem (esquinas, pistas duplas, ruas paralelas próximas), a
    cota é a média dos perfis com peso linear 1 - d/W: entre dois eixos paralelos (pista dupla) a superfície é um
    plano, sem o degrau que a "via mais próxima" deixava na linha de troca; no leito de uma via só, vale o perfil dela."""
    n = len(c)
    soma = np.zeros(T.shape)                # soma dos pesos x cota
    peso = np.zeros(T.shape)
    baixo = np.full(T.shape, -np.inf)
    cima = np.full(T.shape, np.inf)
    for r in ruas:
        W = larguras[r["c"]] + (calcadas[r["c"]] if r["urbana"] else 1.3) + LEITO_FOLGA
        alcance = W + ALCANCE_TALUDE
        Q1, s1 = densificar(r["Q"], 1.0)
        h1 = np.interp(s1, r["s"], r["h"])
        celulas, dists, cotas = [], [], []
        for a in range(0, len(Q1), 100):                 # trechos de ~100 m: caixas pequenas
            q, hq = Q1[max(0, a - 2):a + 102], h1[max(0, a - 2):a + 102]
            x0, x1 = q[:, 0].min() - alcance, q[:, 0].max() + alcance
            z0, z1 = q[:, 1].min() - alcance, q[:, 1].max() + alcance
            j0, j1 = max(0, int((x0 + MEIA) // PASSO)), min(n - 1, int((x1 + MEIA) // PASSO) + 1)
            i0, i1 = max(0, int((z0 + MEIA) // PASSO)), min(n - 1, int((z1 + MEIA) // PASSO) + 1)
            if j0 > j1 or i0 > i1:
                continue
            II, JJ = np.mgrid[i0:i1 + 1, j0:j1 + 1]
            pts = np.c_[c[JJ.ravel()], c[II.ravel()]]
            d, k = cKDTree(q).query(pts, distance_upper_bound=alcance)
            ok = np.isfinite(d)
            if not ok.any():
                continue
            d, R = projetar(q, hq, pts[ok], k[ok])
            celulas.append(II.ravel()[ok] * n + JJ.ravel()[ok]), dists.append(d), cotas.append(R)
        if not celulas:
            continue
        # cada célula conta uma vez por via (a do trecho mais perto: os trechos de 100 m se sobrepõem nas pontas)
        cel, d, R = np.concatenate(celulas), np.concatenate(dists), np.concatenate(cotas)
        ordem = np.lexsort((d, cel))
        cel, d, R = cel[ordem], d[ordem], R[ordem]
        primeiro = np.r_[True, cel[1:] != cel[:-1]]
        cel, d, R = cel[primeiro], d[primeiro], R[primeiro]
        ii, jj = cel // n, cel % n
        dentro = d <= W
        w = (1 - d[dentro] / W) + 1e-6
        np.add.at(soma, (ii[dentro], jj[dentro]), w * R[dentro])
        np.add.at(peso, (ii[dentro], jj[dentro]), w)
        fora = ~dentro
        if fora.any():
            e = d[fora] - W
            np.maximum.at(baixo, (ii[fora], jj[fora]), R[fora] - e * TALUDE_ATERRO)
            np.minimum.at(cima, (ii[fora], jj[fora]), R[fora] + e * TALUDE_CORTE)
    leito = np.where(peso > 0, soma / np.where(peso > 0, peso, 1), np.nan)
    return leito, baixo, cima


# ============================================================================ lotes e praças
def lotes_de(D):
    L = np.array(D.get("lotes") or [], float).reshape(-1, 11)
    x, z = L[:, 0] / 10, L[:, 1] / 10
    a = L[:, 2] / 10 * math.pi / 180
    w, d = L[:, 3] / 10, L[:, 4] / 10
    return x, z, a, w, d, L[:, 5].astype(int)


def gravar_lotes(D, H, c, corredor):
    """Platô de cada lote na cota da calçada em frente (como BuildingKit.buildLots acha a frente), fora do leito das
    ruas (`corredor`): a calçada fica sempre sobre o leito plano e o degrau até o platô cai no recuo do lote."""
    x, z, a, w, d, tipo = lotes_de(D)
    fx = x - np.cos(a + math.pi / 2) * (d / 2 + 0.6)
    fz = z - np.sin(a + math.pi / 2) * (d / 2 + 0.6)
    cota = bilinear(H, fx, fz)
    n = len(c)
    dono = np.full(H.shape, -1, np.int32)
    for k in range(len(x)):
        r = math.hypot(w[k], d[k]) / 2
        j0, j1 = max(0, int((x[k] - r + MEIA) // PASSO)), min(n - 1, int((x[k] + r + MEIA) // PASSO) + 1)
        i0, i1 = max(0, int((z[k] - r + MEIA) // PASSO)), min(n - 1, int((z[k] + r + MEIA) // PASSO) + 1)
        if j0 > j1 or i0 > i1:
            continue
        II, JJ = np.mgrid[i0:i1 + 1, j0:j1 + 1]
        dx, dz = c[JJ] - x[k], c[II] - z[k]
        ca, sa = math.cos(a[k]), math.sin(a[k])
        lx, lz = dx * ca + dz * sa, -dx * sa + dz * ca
        m = (np.abs(lx) <= w[k] / 2) & (np.abs(lz) <= d[k] / 2) & ~corredor[II, JJ]
        H[II[m], JJ[m]] = cota[k]
        dono[II[m], JJ[m]] = k
    return cota, dono, (x, z, a, w, d)


def triangulo(H, x, z, meia=MEIA, passo=PASSO):
    """Altura na grade como o jogo a lê (TerrainField: triângulos com a diagonal (i, j)-(i+1, j+1)); x, z em arrays."""
    n = H.shape[0]
    fx, fz = (np.asarray(x, float) + meia) / passo, (np.asarray(z, float) + meia) / passo
    j = np.clip(np.floor(fx).astype(int), 0, n - 2)
    i = np.clip(np.floor(fz).astype(int), 0, n - 2)
    tx, tz = fx - j, fz - i
    a, b, c, d = H[i, j], H[i, j + 1], H[i + 1, j], H[i + 1, j + 1]
    return np.where(tx >= tz, a + (b - a) * tx + (d - b) * tz, a + (c - a) * tz + (d - c) * tx)


def pontos_no_lote(x, z, a, w, d, passo=0.5, fora=0.0):
    """Pontos (x, z) numa malha de `passo` m dentro do retângulo do lote (aumentado de `fora` m de cada lado)."""
    us = np.linspace(-w / 2 - fora, w / 2 + fora, max(2, int(np.ceil((w + 2 * fora) / passo)) + 1))
    vs = np.linspace(-d / 2 - fora, d / 2 + fora, max(2, int(np.ceil((d + 2 * fora) / passo)) + 1))
    U, V = np.meshgrid(us, vs)
    ca, sa = math.cos(a), math.sin(a)
    return x + U * ca - V * sa, z + U * sa + V * ca


def platos_exatos(H, c, cota, geo, fixo):
    """O jogo desenha o piso de cada lote na cota do platô; a grade de 4 m não faz o degrau entre lotes vizinhos.
    Então: (1) todo ponto da grade que influi num lote (a até 4 m x raiz de 2 do retângulo) e que não é rua nem praça
    (`fixo`) desce para SOB_LOTE abaixo do platô; (2) a cota final do lote é o máximo entre a cota da calçada e o
    terreno lido como o jogo lê dentro do retângulo (onde a rua ou a praça entra no lote) + FOLGA_LOTE. Assim o
    terreno nunca fura o piso de um lote. Devolve (cotas finais, quanto cada ponto desceu)."""
    x, z, a, w, d = geo
    n = len(c)
    antes = H.copy()
    R = PASSO * math.sqrt(2) + 0.01
    for k in range(len(x)):
        r = math.hypot(w[k], d[k]) / 2 + R
        j0, j1 = max(0, int((x[k] - r + MEIA) // PASSO)), min(n - 1, int((x[k] + r + MEIA) // PASSO) + 1)
        i0, i1 = max(0, int((z[k] - r + MEIA) // PASSO)), min(n - 1, int((z[k] + r + MEIA) // PASSO) + 1)
        if j0 > j1 or i0 > i1:
            continue
        II, JJ = np.mgrid[i0:i1 + 1, j0:j1 + 1]
        dx, dz = c[JJ] - x[k], c[II] - z[k]
        ca, sa = math.cos(a[k]), math.sin(a[k])
        lx, lz = np.abs(dx * ca + dz * sa) - w[k] / 2, np.abs(-dx * sa + dz * ca) - d[k] / 2
        m = (np.hypot(np.maximum(lx, 0), np.maximum(lz, 0)) <= R) & ~fixo[II, JJ]
        H[II[m], JJ[m]] = np.minimum(H[II[m], JJ[m]], cota[k] - SOB_LOTE)
    final = np.array(cota, float)
    for k in range(len(x)):
        # a frente inteira (a calçada da própria rua sobe ao longo dela) e o miolo; nas laterais e no fundo, uma rua
        # transversal íngreme fica como barranco junto à borda em vez de levantar o lote todo
        wk, dk = max(0.5, w[k] - 2 * MIOLO_LOTE), max(0.5, d[k] - MIOLO_LOTE)
        sa, ca = math.sin(a[k]), math.cos(a[k])
        # centro de um retângulo do lote em v: (x - sen a * v, z + cos a * v)
        fv = -d[k] / 2 + min(2.0, d[k] / 2)                       # faixa da frente: 4 m de fundo, largura toda
        frente = pontos_no_lote(x[k] - sa * fv, z[k] + ca * fv, a[k], w[k], min(4.0, d[k]))
        mv = -MIOLO_LOTE / 2                                       # miolo: encosta na frente, longe dos lados e do fundo
        miolo = pontos_no_lote(x[k] - sa * mv, z[k] + ca * mv, a[k], wk, dk)
        alto = max(float(triangulo(H, *frente).max()), float(triangulo(H, *miolo).max()))
        final[k] = min(max(cota[k], alto), cota[k] + SUBIDA_LOTE) + FOLGA_LOTE
    return final, antes - H


def muros_dos_lotes(H, cota, geo):
    """Degrau na borda de cada lote: cota do platô menos o terreno mais baixo 0,3 m fora de cada lado (lido como o
    jogo lê). O jogo levanta ali uma saia de grama (degrau baixo) ou um muro de arrimo (acima de 0,6 m); conta os
    que passam de MURO. Devolve (lote, x, z do meio do lado, comprimento, degrau)."""
    x, z, a, w, d = geo
    muros = []
    # lados no referencial do lote (u ao longo da rua, v para dentro; a frente, junto à calçada, em v = -d/2):
    # cantos em meias medidas e a normal para fora
    lados = ((-1, -1, 1, -1, 0, -1), (1, -1, 1, 1, 1, 0), (1, 1, -1, 1, 0, 1), (-1, 1, -1, -1, -1, 0))
    for k in range(len(x)):
        ca, sa = math.cos(a[k]), math.sin(a[k])
        for u0, v0, u1, v1, ou, ov in lados:
            comp = w[k] if v0 == v1 else d[k]
            t = np.linspace(0, 1, max(2, int(math.ceil(comp / 1.5)) + 1))
            U = (u0 + (u1 - u0) * t) * w[k] / 2 + ou * 0.3
            V = (v0 + (v1 - v0) * t) * d[k] / 2 + ov * 0.3
            px, pz = x[k] + U * ca - V * sa, z[k] + U * sa + V * ca
            degrau = float(cota[k] - triangulo(H, px, pz).min())
            if degrau > MURO:
                muros.append((int(k), round(float(px.mean()), 1), round(float(pz.mean()), 1), round(float(comp), 1), round(degrau, 2)))
    return sorted(muros)


def poligonos_de_pracas(D):
    """Polígonos [(nome, pontos Nx2)] das praças e canteiros (`areas`, como StreetSurfaces.buildPlazas os lê) e dos
    triângulos do Calçadão (`pracas`)."""
    out = []
    for rec in D.get("areas") or []:
        x, z, pts = rec[1], rec[2], [(rec[1] / 10, rec[2] / 10)]
        for k in range(3, len(rec) - 1, 2):
            x, z = x + rec[k], z + rec[k + 1]
            pts.append((x / 10, z / 10))
        if len(pts) >= 3:
            out.append((f"areas (tipo {rec[0]})", np.array(pts)))
    for tri in D.get("pracas") or []:
        for t in np.array(tri, float).reshape(-1, 3, 2) / 10:
            out.append(("calçadão", t))
    return out


def dentro_poligono(px, pz, P):
    """Pontos dentro do polígono P (Nx2), pela regra do raio (par/ímpar)."""
    dentro = np.zeros(len(px), bool)
    n = len(P)
    for i in range(n):
        (ax, az), (bx, bz) = P[i], P[(i + 1) % n]
        cruza = ((az > pz) != (bz > pz)) & (px < (bx - ax) * (pz - az) / np.where(bz == az, 1e-9, bz - az) + ax)
        dentro ^= cruza
    return dentro


def gravar_pracas(D, H, c, corredor, mascara=None):
    """Praças, canteiros e o Calçadão: cada um num plano ajustado ao terreno (rampa até 5%), fora do leito das ruas.
    `mascara` (opcional) recebe True nas células das praças."""
    info = {}
    n = len(c)
    for nome, P in poligonos_de_pracas(D):
        j0, j1 = max(0, int((P[:, 0].min() + MEIA) // PASSO)), min(n - 1, int((P[:, 0].max() + MEIA) // PASSO) + 1)
        i0, i1 = max(0, int((P[:, 1].min() + MEIA) // PASSO)), min(n - 1, int((P[:, 1].max() + MEIA) // PASSO) + 1)
        if j0 > j1 or i0 > i1:
            continue
        II, JJ = np.mgrid[i0:i1 + 1, j0:j1 + 1]
        ii, jj = II.ravel(), JJ.ravel()
        px, pz = c[jj], c[ii]
        m = dentro_poligono(px, pz, P) & ~corredor[ii, jj]
        if m.sum() < 3:
            continue
        ii, jj, px, pz = ii[m], jj[m], px[m], pz[m]
        A = np.c_[np.ones(len(px)), px - px.mean(), pz - pz.mean()]
        k = np.linalg.lstsq(A, H[ii, jj], rcond=None)[0]
        g = float(np.hypot(k[1], k[2]))
        if g > 0.05:
            k[1:] *= 0.05 / g
        H[ii, jj] = k[0] + k[1] * (px - px.mean()) + k[2] * (pz - pz.mean())
        if mascara is not None:
            mascara[ii, jj] = True
        e = info.setdefault(nome, dict(n=0, celulas=0, rampa_max=0.0))
        e["n"] += 1
        e["celulas"] += int(len(px))
        e["rampa_max"] = round(max(e["rampa_max"], min(g, .05) * 100), 1)
    return info


# ============================================================================ verificações
def encadear(rs):
    """Junta os pedaços de uma via que se tocam pelas pontas e devolve a cadeia mais longa (pontos, cota, natural)."""
    pedacos = [(r["Q"], r["h"], r["nat"]) for r in rs]
    cadeias = []
    perto = lambda u, v: math.hypot(u[0] - v[0], u[1] - v[1]) < 1.5
    while pedacos:
        Q, h, nat = pedacos.pop(0)
        cresceu = True
        while cresceu:
            cresceu = False
            for i, (q, hh, nn) in enumerate(pedacos):
                if perto(Q[-1], q[0]):
                    Q, h, nat = np.r_[Q, q[1:]], np.r_[h, hh[1:]], np.r_[nat, nn[1:]]
                elif perto(Q[-1], q[-1]):
                    Q, h, nat = np.r_[Q, q[::-1][1:]], np.r_[h, hh[::-1][1:]], np.r_[nat, nn[::-1][1:]]
                elif perto(Q[0], q[-1]):
                    Q, h, nat = np.r_[q, Q[1:]], np.r_[hh, h[1:]], np.r_[nn, nat[1:]]
                elif perto(Q[0], q[0]):
                    Q, h, nat = np.r_[q[::-1], Q[1:]], np.r_[hh[::-1], h[1:]], np.r_[nn[::-1], nat[1:]]
                else:
                    continue
                pedacos.pop(i)
                cresceu = True
                break
        cadeias.append((Q, h, nat))
    comp = lambda c: float(np.hypot(*np.diff(c[0], axis=0).T).sum())
    return max(cadeias, key=comp)


def rampa_media(h, s, passo=30.0):
    t = np.arange(0, s[-1] + 1e-6, passo)
    v = np.interp(t, s, h)
    return float(np.abs(np.diff(v)).sum() / max(1e-6, t[-1]) * 100) if len(t) > 1 else 0.0


def rampa_max(h, s, janela):
    best = 0.0
    for a in range(len(s)):
        b = np.searchsorted(s, s[a] + janela)
        if b < len(s):
            best = max(best, abs(h[b] - h[a]) / (s[b] - s[a]) * 100)
    return best


def caminho_d8(G, passo, meia, x, z, limite=4000):
    """Segue a maior descida (D8) a partir de (x, z) numa grade sem depressões; devolve o ponto final."""
    n = G.shape[0]
    i, j = int(round((z + meia) / passo)), int(round((x + meia) / passo))
    for _ in range(limite):
        best, bi, bj = 0.0, i, j
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                u, v = i + a, j + b
                if (a or b) and 0 <= u < n and 0 <= v < n:
                    s = (G[i, j] - G[u, v]) / math.hypot(a, b)
                    if s > best:
                        best, bi, bj = s, u, v
        if (bi, bj) == (i, j):
            break
        i, j = bi, bj
        if i in (0, n - 1) or j in (0, n - 1):
            break
    return -meia + j * passo, -meia + i * passo


def preencher(G, eps=0.0):
    """Priority-flood: grade sem depressões (cada célula no mínimo na cota de saída da água; eps > 0 inclina
    os trechos planos rumo à saída, para a busca da maior descida não parar neles)."""
    import heapq
    n = G.shape[0]
    F = G.copy()
    feito = np.zeros(G.shape, bool)
    fila = []
    for i in range(n):
        for j in (0, n - 1):
            heapq.heappush(fila, (F[i, j], i, j)); feito[i, j] = True
    for j in range(1, n - 1):
        for i in (0, n - 1):
            heapq.heappush(fila, (F[i, j], i, j)); feito[i, j] = True
    while fila:
        h, i, j = heapq.heappop(fila)
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                u, v = i + a, j + b
                if 0 <= u < n and 0 <= v < n and not feito[u, v]:
                    feito[u, v] = True
                    F[u, v] = max(F[u, v], h + eps)
                    heapq.heappush(fila, (F[u, v], u, v))
    return F


# ============================================================================ principal
def main():
    args = set(sys.argv[1:])
    if "--baixar" in args:
        baixar()
    for p in (COP, SRTM):
        if not p.exists():
            sys.exit(f"falta {p.relative_to(RAIZ)}: rode com --baixar")
    t0 = time.time()
    D = json.loads(MAPA.read_text(encoding="utf-8"))
    larguras = {int(k): v for k, v in D["larguras"].items()}
    calcadas = {int(k): v for k, v in D["calcadas"].items()}

    log("1-3. DEMs: leitura, fusão e limpeza")
    dem = preparar_dem(G_MEIA)
    log(f"     Copernicus - SRTM: média {dem['est']['media']:+.2f} m, dp {dem['est']['dp']:.2f} m, "
        f"{dem['est']['divergentes']:.2f}% acima de {FUSAO_LIMITE:.0f} m; abertura média {dem['est']['abertura_media']:.2f} m")

    log("4. grade do jogo (4 m) e horizonte (32 m)")
    c, X, Z = grade(MEIA, PASSO)
    T = amostrar(dem, "limpo", X.ravel(), Z.ravel()).reshape(X.shape)
    gc, GX, GZ = grade(G_MEIA, G_PASSO)
    TG = amostrar(dem, "limpo", GX.ravel(), GZ.ravel()).reshape(GX.shape)

    log("5. condicionamento das ruas")
    ruas = ler_ruas(D)
    nos = condicionar_ruas(ruas, T, larguras)
    log("6. ruas, lotes e praças na grade")
    leito, baixo, cima = gravar_ruas(ruas, T, larguras, calcadas, c)
    conflito = baixo > cima
    H = np.clip(T, baixo, cima)
    H[conflito] = (baixo[conflito] + cima[conflito]) / 2
    H = np.where(np.isfinite(leito), leito, H)
    corredor = np.isfinite(leito)
    cota_lote, dono, geo = gravar_lotes(D, H, c, corredor)
    em_praca = np.zeros(H.shape, bool)
    pracas = gravar_pracas(D, H, c, corredor, em_praca)
    cota_rua = cota_lote.copy()
    cota_lote, desceu = platos_exatos(H, c, cota_lote, geo, corredor | em_praca)
    log(f"     platôs: terreno rebaixado em {(desceu > 0.01).sum()} pontos (máx. {desceu.max():.1f} m); "
        f"{(cota_lote - cota_rua > 0.1).sum()} lotes subiram mais de 10 cm (rua ou praça dentro do lote)")
    muros = muros_dos_lotes(H, cota_lote, geo)
    datum = float(bilinear(H, 0.0, 0.0))                 # o Calçadão fica em y = 0
    # horizonte: a grade grossa repete a fina onde as duas existem (sem degrau na emenda)
    dentro = (np.abs(GX) <= MEIA) & (np.abs(GZ) <= MEIA)
    TG[dentro] = bilinear(H, GX[dentro], GZ[dentro])

    log("7. verificações")
    ver = verificar(dem, ruas, nos, T, H, datum, conflito, muros)
    escrever(D, H, TG, datum, cota_lote, muros, dem, ver, nos, conflito, pracas)
    if "--sem-imagens" not in args:
        imagens(D, dem, T, H, datum, ruas)
    log(f"pronto em {time.time() - t0:.0f} s")


def verificar(dem, ruas, nos, T, H, datum, conflito, muros):
    v = {}
    pts = []
    for nome, x, z in PONTOS:
        srtm = float(amostrar(dem, "srtm", [x], [z], ordem=1)[0])
        cop = float(amostrar(dem, "cop", [x], [z], ordem=1)[0])
        nat, fim = float(bilinear(T, x, z)), float(bilinear(H, x, z))
        pts.append(dict(nome=nome, x=x, z=z, srtm=round(srtm, 1), copernicus=round(cop, 1), natural=round(nat, 1),
                        final=round(fim, 1), y=round(fim - datum, 1), dif_srtm=round(fim - srtm, 1)))
    v["pontos"] = pts
    fora = [p for p in pts if abs(p["dif_srtm"]) > 7 and not p["nome"].startswith("Cava")]
    v["pontos_ok"] = not fora
    y = {p["nome"]: p["y"] for p in pts}
    v["datum"] = round(datum, 2)
    v["topo_oeste_y"], v["saida_norte_y"] = y["Topo oeste"], y["Saída norte do vale"]
    v["referencias_ok"] = abs(y["Calçadão"]) <= 0.5 and abs(y["Topo oeste"] - 69) <= 7 and abs(y["Saída norte do vale"] + 54) <= 7

    # rampas por via (medidas no perfil condicionado)
    excesso, medias = [], {}
    porNome = {}
    for r in ruas:
        h, s = r["h"], r["s"]
        if len(s) > 1:
            g = np.abs(np.diff(h)) / np.maximum(1e-6, np.diff(s))
            gm = float(g.max()) if len(g) else 0.0
            if gm > RAMPA_MAX[r["c"]] + 0.002:
                excesso.append((r["n"] or "(sem nome)", r["c"], round(gm * 100, 1)))
        porNome.setdefault(r["n"], []).append(r)
    for nome, ref in RAMPAS_REF.items():
        rs = porNome.get(nome, [])
        if not rs:
            continue
        Q, h, nat = encadear(rs)                           # a cadeia mais longa da via (como na pesquisa)
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(Q, axis=0).T))]
        medias[nome] = dict(ref=ref, comprimento=round(float(s[-1])), condicionada=round(rampa_media(h, s), 1),
                            natural=round(rampa_media(nat, s), 1), max90=round(rampa_max(h, s, 90), 1))
    v["rampas_acima_do_limite"] = excesso
    v["rampas_medias"] = medias
    v["rampas_ok"] = not excesso and all(abs(m["condicionada"] - m["ref"]) <= 1.5 for m in medias.values())

    # cruzamentos: rampa do platô e diferença entre os perfis que chegam
    pior_rampa, pior_dif, ncruz = 0.0, 0.0, 0
    for no in nos.values():
        if no["grau"] < 3:
            continue
        ncruz += 1
        pior_rampa = max(pior_rampa, float(np.hypot(*no["g"])))
        fins = [r["h"][0 if p == "a" else -1] for r, p in no["inc"]]
        pior_dif = max(pior_dif, max(fins) - min(fins))
    v["cruzamentos"] = dict(n=ncruz, rampa_max=round(pior_rampa * 100, 2), dif_max_cm=round(pior_dif * 100, 2))
    v["cruzamentos_ok"] = pior_rampa <= PLATO_RAMPA + 1e-6 and pior_dif <= 0.02

    # drenagem: os dois vales saem para o norte (em grade de 32 m sem depressões)
    G = H[::8, ::8].astype(np.float64)
    F = preencher(G, 1e-4)
    destino = {}
    for nome, x, z in (("Vale do Ourives", -584, 477), ("Vale leste", 1000, 800)):
        ex, ez = caminho_d8(F, PASSO * 8, MEIA, x, z)
        destino[nome] = [round(ex), round(ez)]
    v["drenagem"] = destino
    v["drenagem_ok"] = all(ez < -2500 for _, ez in destino.values())
    # poças artificiais sobre as ruas (8 m): depressões > 0,5 m que não existem no terreno natural
    G8, T8 = H[::2, ::2], T[::2, ::2]
    pf, pn = preencher(G8) - G8, preencher(T8) - T8
    rua8 = np.zeros(G8.shape, bool)
    for r in ruas:
        j = np.clip(((r["Q"][:, 0] + MEIA) / (PASSO * 2)).round().astype(int), 0, G8.shape[1] - 1)
        i = np.clip(((r["Q"][:, 1] + MEIA) / (PASSO * 2)).round().astype(int), 0, G8.shape[0] - 1)
        rua8[i, j] = True
    # artificial = o condicionamento acrescenta mais de 0,5 m de profundidade a uma depressão sobre a rua; as que já
    # existem (Lago dos Ourives, a cava, açudes, a várzea rasa) ficam só contadas
    pocas = rua8 & (pf - pn > 0.5)
    v["pocas_em_ruas"] = int(pocas.sum())
    v["pocas_naturais_em_ruas"] = int((rua8 & (pf > 0.5) & ~pocas).sum())
    v["poca_acrescimo_max"] = round(float(np.where(rua8, pf - pn, 0).max()), 2)
    v["pocas_ok"] = v["pocas_em_ruas"] == 0
    v["conflitos_de_talude"] = int(conflito.sum())
    alturas = np.array([abs(m[4]) for m in muros]) if muros else np.zeros(0)
    v["muros"] = dict(n=len(muros), ate_3m=int((alturas <= 3).sum()), acima_3m=int((alturas > 3).sum()),
                      max=round(float(alturas.max()), 1) if len(alturas) else 0)
    v["corte_aterro"] = dict(corte_max=round(float((T - H).max()), 1), aterro_max=round(float((H - T).max()), 1),
                             mexido_pct=round(float((np.abs(H - T) > 0.5).mean() * 100), 1))
    for k in ("pontos_ok", "referencias_ok", "rampas_ok", "cruzamentos_ok", "drenagem_ok", "pocas_ok"):
        log(f"     {k}: {'OK' if v[k] else 'FALHOU'}")
    return v


def soma_lotes(lotes):
    """Soma de conferência dos números de `lotes` (inteiros): sum(v * (i % 97 + 1)); exata em double no JS."""
    return int(sum(int(v) * (i % 97 + 1) for i, v in enumerate(lotes)))


def numero(o):
    """Escalares do numpy (float32, int64...) no JSON."""
    if isinstance(o, np.generic):
        return o.item()
    raise TypeError(type(o))


def codificar(G, base):
    """cm acima de `base`, diferença ao vizinho da linha (int16)."""
    q = np.round((G - base) * 100).astype(np.int64)
    if q.min() < 0 or q.max() > 65535:
        raise ValueError("faixa de altura grande demais para 16 bits")
    d = q.copy()
    d[:, 1:] = q[:, 1:] - q[:, :-1]
    if np.abs(d).max() > 32767:
        raise ValueError("degrau grande demais para int16")
    return d.astype("<i2")


def escrever(D, H, TG, datum, cota_lote, muros, dem, ver, nos, conflito, pracas):
    base = float(np.floor(min(H.min(), TG.min())))
    fino, grosso = codificar(H, base), codificar(TG, base)
    blob = zlib.compress(fino.tobytes() + grosso.tobytes(), 9)
    SAIDA_BIN.write_bytes(blob)
    lotes = D.get("lotes") or []
    meta = {
        "versao": 1,
        "gerador": "tools/gerar_terreno.py",
        "fontes": ["Copernicus DEM GLO-30 (ESA/Airbus)", "SRTM 1\" (NASA/USGS)"],
        "projecao": {"lon0": LON0, "lat0": LAT0, "kx": KX, "kz": KZ, "nota": "igual a tools/gerar_cidade.py"},
        "datum": round(datum, 2),
        "escala": 0.01,
        "base": base,
        "codificacao": "zlib; int16 little-endian em cm acima de base; cada linha guarda o 1o valor e as diferenças ao vizinho",
        "fina": {"meia": MEIA, "passo": PASSO, "n": N, "linhas": "z de -meia a +meia (norte -> sul)", "colunas": "x de -meia a +meia"},
        "grossa": {"meia": G_MEIA, "passo": G_PASSO, "n": GN},
        # soma de conferência dos lotes do mapa (o jogo refaz a conta: se o mapa for gerado de novo, as cotas não valem)
        "mapa": {"arquivo": MAPA.name, "lotes": len(lotes) // 11, "soma_lotes": soma_lotes(lotes)},
        "lotes_cota_cm": [int(round((v - datum) * 100)) for v in cota_lote],
        "muros": [[k, x, z, comp, dif] for k, x, z, comp, dif in muros],
        "pracas": pracas,
        "fusao": {k: round(v, 3) if isinstance(v, float) else v for k, v in dem["est"].items()},
        "verificacao": ver,
    }
    SAIDA_JSON.write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":"), default=numero), encoding="utf-8")
    log(f"     {SAIDA_BIN.name}: {len(blob) / 1e6:.2f} MB; {SAIDA_JSON.name}: {SAIDA_JSON.stat().st_size / 1e6:.2f} MB; "
        f"y de {H.min() - datum:+.1f} a {H.max() - datum:+.1f} m (datum {datum:.2f} m)")


def imagens(D, dem, T, H, datum, ruas):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.colors import LightSource, TwoSlopeNorm
    DOCS.mkdir(parents=True, exist_ok=True)
    ext = (-MEIA, MEIA, MEIA, -MEIA)
    th = np.linspace(0, 2 * np.pi, 400)

    def base(ax, titulo):
        ax.plot(3200 * np.cos(th), 3200 * np.sin(th), color="#225522", lw=1, ls="--")
        ax.set_xlim(-MEIA, MEIA), ax.set_ylim(MEIA, -MEIA)
        ax.set_xlabel("x do jogo (m, leste →)"), ax.set_ylabel("z do jogo (m, sul ↓)")
        ax.set_title(titulo, fontsize=10)

    # relevo final (sombreado) com as ruas
    Y = (H - datum)[::2, ::2]
    rgb = LightSource(315, 40).shade(Y, cmap=plt.get_cmap("terrain"), norm=plt.Normalize(-80, 100), blend_mode="soft", vert_exag=2, dx=8, dy=8)
    fig, ax = plt.subplots(figsize=(11, 11), dpi=100)
    ax.imshow(rgb, extent=ext)
    cc = np.linspace(-MEIA, MEIA, Y.shape[0])
    cs = ax.contour(cc, cc, Y, levels=np.arange(-80, 110, 10), colors="k", linewidths=0.3, alpha=0.4)
    ax.clabel(ax.contour(cc, cc, Y, levels=np.arange(-50, 110, 50), colors="k", linewidths=0.8, alpha=0.6), fmt="%+d m", fontsize=8)
    for r in ruas:
        ax.plot(r["Q"][:, 0], r["Q"][:, 1], color="#ffd84a" if r["c"] <= 2 else "#ffffff", lw=1.2 if r["c"] <= 2 else 0.4, alpha=0.85)
    base(ax, f"Relevo condicionado (grade de 4 m): y do jogo = altitude − {datum:.1f} m · curvas de 10 m")
    fig.savefig(DOCS / "relevo_condicionado.jpg", bbox_inches="tight", pil_kwargs={"quality": 85}), plt.close(fig)

    # cortes e aterros (final − natural)
    fig, ax = plt.subplots(figsize=(11, 11), dpi=100)
    im = ax.imshow((H - T)[::2, ::2], extent=ext, cmap="RdBu_r", norm=TwoSlopeNorm(0, -6, 6))
    for r in ruas:
        if r["c"] <= 2:
            ax.plot(r["Q"][:, 0], r["Q"][:, 1], color="#333", lw=0.4, alpha=0.5)
    fig.colorbar(im, ax=ax, shrink=0.6, label="final − natural (m): vermelho = aterro, azul = corte")
    base(ax, "Cortes e aterros do condicionamento (ruas, cruzamentos, lotes e praças)")
    fig.savefig(DOCS / "cortes_aterros.jpg", bbox_inches="tight", pil_kwargs={"quality": 85}), plt.close(fig)

    # concordância das fontes (Copernicus − SRTM) na janela do mapa
    c, X, Z = grade(MEIA, PASSO * 4)
    dif = (amostrar(dem, "cop", X.ravel(), Z.ravel(), 1) - amostrar(dem, "srtm", X.ravel(), Z.ravel(), 1)).reshape(X.shape)
    fig, ax = plt.subplots(figsize=(11, 11), dpi=100)
    im = ax.imshow(dif, extent=ext, cmap="PuOr_r", norm=TwoSlopeNorm(0, -20, 20))
    fig.colorbar(im, ax=ax, shrink=0.6, label="Copernicus (2011-15) − SRTM (2000), m")
    base(ax, "Diferença entre as fontes (|dif| > 15 m: vale a menor cota, mais perto do chão)")
    fig.savefig(DOCS / "fontes_diferenca.jpg", bbox_inches="tight", pil_kwargs={"quality": 85}), plt.close(fig)


if __name__ == "__main__":
    main()
