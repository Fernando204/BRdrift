"""Artes do trailer (PNG 1920x1080): logo BR-DRIFT, legendas, imagens enquadradas, vinheta e tarjas."""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

W, H = 1920, 1080
IMG = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'imagens')   # prints do jogo
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets')
os.makedirs(OUT, exist_ok=True)
RED, ORANGE = (255, 77, 58), (255, 122, 69)


def font(size, style='Bold'):
    try:
        f = ImageFont.truetype(r'C:\Windows\Fonts\bahnschrift.ttf', size)
        names = [n.decode() if isinstance(n, bytes) else n for n in f.get_variation_names()]
        want = next((n for n in names if n.replace(' ', '').lower() == style.replace(' ', '').lower()), None)
        if want:
            f.set_variation_by_name(want)
        return f
    except Exception:
        return ImageFont.truetype(r'C:\Windows\Fonts\seguibl.ttf', size)


def shear(img, k=0.2):
    """Itálico: inclina a imagem (o topo para a direita)."""
    w, h = img.size
    extra = int(h * k)
    return img.transform((w + extra, h), Image.AFFINE, (1, k, -extra, 0, 1, 0), resample=Image.BICUBIC)


def gradient_text(text, f, c0, c1):
    l, t, r, b = f.getbbox(text)
    w, h = r - l + 4, b - t + 4
    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).text((-l + 2, -t + 2), text, font=f, fill=255)
    grad = Image.new('RGBA', (w, h))
    gd = ImageDraw.Draw(grad)
    for y in range(h):
        k = y / max(1, h - 1)
        gd.line([(0, y), (w, y)], fill=tuple(int(c0[i] + (c1[i] - c0[i]) * k) for i in range(3)) + (255,))
    grad.putalpha(mask)
    return grad


def spaced(draw, xy, text, f, fill, tracking):
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=f, fill=fill)
        x += f.getlength(ch) + tracking
    return x


def text_width(text, f, tracking):
    return sum(f.getlength(ch) + tracking for ch in text) - tracking


# ------------------------------------------------------------------ logo
def logo(scale=1.0, sub=None):
    big = font(int(230 * scale), 'Bold Condensed')
    red = gradient_text('BR-DRIFT', big, (255, 96, 70), (230, 50, 40))
    white = gradient_text('BR-DRIFT', big, (255, 255, 255), (205, 212, 224))
    split = int(big.getlength('BR') - big.getbbox('BR-DRIFT')[0] + 2)    # "BR" vermelho, "-DRIFT" branco
    word = white.copy()
    word.paste(red.crop((0, 0, split, red.height)), (0, 0))
    word = shear(word, 0.22)
    # marca: quadrado inclinado vermelho (como no jogo) com brilho
    m = int(150 * scale)
    mark = Image.new('RGBA', (m, m), (0, 0, 0, 0))
    md = ImageDraw.Draw(mark)
    for y in range(m):
        k = y / m
        md.line([(0, y), (m, y)], fill=(255, int(77 + 45 * k), int(58 + 11 * k), 255))
    rmask = Image.new('L', (m, m), 0)
    ImageDraw.Draw(rmask).rounded_rectangle([0, 0, m - 1, m - 1], radius=int(m * 0.2), fill=255)
    mark.putalpha(rmask)
    mark = shear(mark, 0.3)
    canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    total = mark.width + int(36 * scale) + word.width
    x0 = (W - total) // 2
    y0 = (H - word.height) // 2 - (int(40 * scale) if sub else 0)
    my = y0 + (word.height - mark.height) // 2 + int(8 * scale)
    # brilho vermelho atrás
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    glow.paste(mark, (x0, my), mark)
    glow.paste(Image.new('RGBA', word.size, RED + (255,)), (x0 + mark.width + int(36 * scale), y0), word)
    glow = glow.filter(ImageFilter.GaussianBlur(38 * scale))
    glow.putalpha(glow.getchannel('A').point(lambda a: int(a * 0.55)))
    canvas = Image.alpha_composite(canvas, glow)
    canvas.paste(mark, (x0, my), mark)
    canvas.paste(word, (x0 + mark.width + int(36 * scale), y0), word)
    # riscos de velocidade
    d = ImageDraw.Draw(canvas)
    for k, (dy, ln) in enumerate([(0.22, 260), (0.5, 380), (0.78, 200)]):
        y = int(y0 + word.height * dy)
        xr = x0 - int(40 * scale)
        d.line([(xr - int(ln * scale), y), (xr, y)], fill=(255, 255, 255, 150 - k * 30), width=max(2, int(6 * scale)))
    if sub:
        f = font(int(40 * scale), 'SemiBold')
        tw = text_width(sub, f, int(10 * scale))
        spaced(d, ((W - tw) // 2, y0 + word.height + int(30 * scale)), sub, f, (235, 238, 245, 255), int(10 * scale))
    return canvas


# ------------------------------------------------------------------ legendas
def caption(small, big, center=False, size=104, right=False):
    canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas)
    fb, fs = font(size, 'Bold Condensed'), font(36, 'SemiBold')
    bw = text_width(big, fb, 2)
    sw = text_width(small, fs, 7) if small else 0
    if center:
        bx, by = (W - bw) // 2, 470
        sx, sy = (W - sw) // 2, by - 62
    elif right:
        bx, by = W - 120 - bw, 800
        sx, sy = W - 120 - sw - 84, by - 58
    else:
        bx, by = 120, 800
        sx, sy = 128, by - 58
    # painel escuro atrás do texto (lê bem em cima de céu e areia)
    panel = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    top, bottom = (sy if small else by) - 26, by + int(size * 1.12)
    if center:
        pw = int(max(bw, sw) + 260)
        ImageDraw.Draw(panel).rectangle([(W - pw) // 2, top, (W + pw) // 2, bottom], fill=(6, 9, 14, 150))
        panel = panel.filter(ImageFilter.GaussianBlur(28))
    else:
        edge = int(bx + max(bw, sw + 84) + 220) if not right else int(min(bx, sx) - 220)
        pd = ImageDraw.Draw(panel)
        for x in range(0, W):
            k = 1 - max(0, (x - (edge - 320)) / 320) if not right else 1 - max(0, ((edge + 320) - x) / 320)
            if k > 0:
                pd.line([(x, top), (x, bottom)], fill=(6, 9, 14, int(160 * min(k, 1))))
        panel = panel.filter(ImageFilter.GaussianBlur(14))
    canvas = Image.alpha_composite(canvas, panel)
    # sombra
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    spaced(sd, (bx + 4, by + 6), big, fb, (0, 0, 0, 200), 2)
    if small:
        spaced(sd, (sx + 2, sy + 3), small, fs, (0, 0, 0, 200), 7)
    shadow = shadow.filter(ImageFilter.GaussianBlur(10))
    canvas = Image.alpha_composite(canvas, shadow)
    d = ImageDraw.Draw(canvas)
    if small:
        # faixa vermelha inclinada antes do rótulo
        if not center:
            d.polygon([(sx - 2, sy + 40), (sx + 12, sy + 2), (sx + 70, sy + 2), (sx + 56, sy + 40)], fill=RED + (255,))
            spaced(d, (sx + 84, sy), small, fs, ORANGE + (255,), 7)
        else:
            spaced(d, (sx, sy), small, fs, ORANGE + (255,), 7)
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    spaced(ImageDraw.Draw(layer), (bx, by), big, fb, (255, 255, 255, 255), 2)
    # leve itálico só no texto grande
    box = layer.getbbox()
    if box:
        part = shear(layer.crop(box), 0.12)
        canvas.paste(part, (box[0] - int(part.height * 0.06), box[1]), part)
    return canvas


# ------------------------------------------------------------------ imagens
def cover(im, box=None):
    if box:
        im = im.crop(box)
    s = max(W / im.width, H / im.height)
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    x, y = (im.width - W) // 2, (im.height - H) // 2
    return im.crop((x, y, x + W, y + H))


def letterbox_blur(im):
    """Imagem larga inteira no meio, com ela mesma desfocada e escura atrás (sem cortar o carro)."""
    bg = cover(im).filter(ImageFilter.GaussianBlur(40))
    bg = Image.blend(bg, Image.new('RGB', (W, H), (8, 11, 18)), 0.45)
    s = W / im.width
    fg = im.resize((W, round(im.height * s)), Image.LANCZOS)
    y = (H - fg.height) // 2
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rectangle([0, y - 6, W, y + fg.height + 6], fill=(0, 0, 0, 170))
    shadow = shadow.filter(ImageFilter.GaussianBlur(18))
    out = Image.alpha_composite(bg.convert('RGBA'), shadow)
    out.paste(fg, (0, y))
    d = ImageDraw.Draw(out)
    d.line([(0, y - 1), (W, y - 1)], fill=RED + (255,), width=3)
    d.line([(0, y + fg.height), (W, y + fg.height)], fill=RED + (255,), width=3)
    return out.convert('RGB')


def load(name):
    return Image.open(os.path.join(IMG, name)).convert('RGB')


def save(img, name):
    img.save(os.path.join(OUT, name))


save(letterbox_blur(load('23.png')), 'still_23.png')
save(letterbox_blur(load('24.png')), 'still_24.png')
save(cover(load('25.webp')), 'still_25.png')
save(letterbox_blur(load('26.webp')), 'still_26.png')
save(cover(load('27.webp'), (0, 0, 1520, 855)), 'still_27.png')   # sem a marca d'água do canto

save(logo(), 'logo.png')
save(logo(0.8, 'ACELERE · DERRAPE · PERSONALIZE'), 'logo_end.png')

CAPTIONS = {
    'c_intro1': ('SALTO DE PIRAPORA · SP', 'AS RUAS SÃO DE VERDADE.', True),
    'c_intro2': ('', 'A MADRUGADA É SUA.', True),
    'c_combo': ('DRIFT', 'COMBO ATÉ ×4', False),
    'c_terrain': ('PISTA · CIDADE · TERRA', 'DERRAPE ONDE QUISER', False),
    'c_tune': ('OFICINA', 'MONTE DO SEU JEITO', 'right'),
    'c_paint': ('PINTURA', 'PEÇA POR PEÇA', False),
    'c_kit': ('BODY-KIT · RODAS ESPORTIVAS · REBAIXAMENTO', 'ESTILO DE PISTA', False),
    'c_beach': ('ENSEADA DO SOL', 'DA CIDADE PARA A PRAIA', False),
    'c_modes': ('TÁXI · PESCA · POSTOS', 'MUITO ALÉM DO DRIFT', False),
    'c_night': ('CICLO DE DIA E NOITE', 'DO PÔR DO SOL À MADRUGADA', False),
    'c_online': ('SALAS COM ATÉ 32 PILOTOS', 'JOGUE ONLINE', False),
    'c_end2': ('', 'JOGUE NO NAVEGADOR', True),
}
for key, (small, big, place) in CAPTIONS.items():
    save(caption(small, big, center=place is True, right=place == 'right'), key + '.png')

# fim: chamada embaixo do logo
end = Image.new('RGBA', (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(end)
f = font(40, 'SemiBold')
txt = 'JOGUE NO NAVEGADOR  ·  ONLINE COM OS AMIGOS'
tw = text_width(txt, f, 6)
spaced(d, ((W - tw) // 2, 830), txt, f, (255, 255, 255, 230), 6)
d.rectangle([(W - 120) // 2, 800, (W + 120) // 2, 805], fill=RED + (255,))
save(end, 'c_end.png')

# vinheta e tarjas de cinema
vig = Image.new('L', (W, H), 0)
ImageDraw.Draw(vig).ellipse([-W * 0.18, -H * 0.3, W * 1.18, H * 1.3], fill=255)
vig = vig.filter(ImageFilter.GaussianBlur(160))
alpha = ImageChops.invert(vig).point(lambda a: int(a * 0.62))
v = Image.new('RGBA', (W, H), (0, 0, 0, 255))
v.putalpha(alpha)
save(v, 'vignette.png')
bars = Image.new('RGBA', (W, H), (0, 0, 0, 0))
ImageDraw.Draw(bars).rectangle([0, 0, W, 110], fill=(0, 0, 0, 255))
ImageDraw.Draw(bars).rectangle([0, H - 110, W, H], fill=(0, 0, 0, 255))
save(bars, 'bars.png')
print('ok', sorted(os.listdir(OUT)))
