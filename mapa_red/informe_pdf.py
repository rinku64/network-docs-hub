"""PDF sencillo sin librerías (idea tomada de la página de documentos original, hecha en colaboración): una tabla en hojas A4 horizontales, con encabezado, filas alternadas,
textos que se parten en varias líneas y «Página N de M». Se usa para exportar la bitácora de Documentos.

Usa las letras Helvetica que trae todo lector de PDF, con la codificación de Windows (WinAnsi): tildes, ñ, ¿ y ¡ salen bien; lo que no
cabe en esa codificación (emojis, otros alfabetos) se cambia por «?»."""

# anchos de Helvetica para los caracteres 32..126 (en milésimas del tamaño de la letra)
_ANCHOS = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
           278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667,
           611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833,
           556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
ACENTO = (0.102, 0.522, 0.769)          # #1a85c4, el acento de la plataforma en modo claro
TINTA = (0.078, 0.094, 0.129)           # #141821
SUAVE = (0.373, 0.404, 0.463)           # #5f6776
LINEA = (0.886, 0.902, 0.925)           # #e2e6ec
FONDO = (0.957, 0.965, 0.976)           # #f4f6f9


def texto_pdf(s):
    """UTF-8 → Windows-1252, sin saltos de línea ni caracteres de control."""
    s = ''.join(' ' if ord(c) < 32 else c for c in str(s or ''))
    s = s.translate(str.maketrans({'→': '->', '—': '-', '–': '-', '…': '...', '“': '"', '”': '"', '‘': "'", '’': "'", '›': '>', '«': '"', '»': '"'}))
    return s.encode('cp1252', 'replace')


class Pdf:
    W, H = 842, 595                     # A4 horizontal, en puntos

    def __init__(self):
        self.paginas, self.actual = [], -1

    def pagina(self):
        self.paginas.append([])
        self.actual = len(self.paginas) - 1

    def _op(self, b):
        self.paginas[self.actual].append(b if isinstance(b, bytes) else b.encode('ascii'))

    @staticmethod
    def _rgb(c):
        return '%.3f %.3f %.3f' % c

    def rect(self, x, y, w, h, color):
        self._op('%s rg %.2f %.2f %.2f %.2f re f' % (self._rgb(color), x, self.H - y - h, w, h))

    def linea(self, x1, x2, y, color, grosor=0.5):
        self._op('%s RG %.2f w %.2f %.2f m %.2f %.2f l S' % (self._rgb(color), grosor, x1, self.H - y, x2, self.H - y))

    def texto(self, x, y, b, tam, negrita=False, color=TINTA):
        if not b:
            return
        esc = b.replace(b'\\', b'\\\\').replace(b'(', b'\\(').replace(b')', b'\\)')
        self._op(b'%s rg BT /%s %.1f Tf %.2f %.2f Td (' % (self._rgb(color).encode(), b'F2' if negrita else b'F1', tam, x, self.H - y) + esc + b') Tj ET')

    @staticmethod
    def ancho(b, tam, negrita=False):
        return sum(_ANCHOS[c - 32] if 32 <= c <= 126 else 556 for c in b) * tam / 1000 * (1.07 if negrita else 1)

    def partir(self, b, maximo, tam):
        lineas, linea = [], b''
        for palabra in b.split():
            while self.ancho(palabra, tam) > maximo:                  # palabra más larga que la columna
                i = 1
                while i < len(palabra) and self.ancho(palabra[:i + 1], tam) <= maximo:
                    i += 1
                if linea:
                    lineas.append(linea)
                    linea = b''
                lineas.append(palabra[:i])
                palabra = palabra[i:]
            prueba = palabra if not linea else linea + b' ' + palabra
            if linea and self.ancho(prueba, tam) > maximo:
                lineas.append(linea)
                linea = palabra
            else:
                linea = prueba
        if linea or not lineas:
            lineas.append(linea)
        return lineas

    def salida(self):
        n = len(self.paginas)
        objs = {1: b'<< /Type /Catalog /Pages 2 0 R >>',
                2: ('<< /Type /Pages /Kids [%s] /Count %d >>' % (' '.join('%d 0 R' % (5 + 2 * i) for i in range(n)), n)).encode(),
                3: b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
                4: b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'}
        for i, ops in enumerate(self.paginas):
            cuerpo = b'\n'.join(ops) + b'\n'
            objs[5 + 2 * i] = ('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents %d 0 R >>' % (self.W, self.H, 6 + 2 * i)).encode()
            objs[6 + 2 * i] = b'<< /Length %d >>\nstream\n' % len(cuerpo) + cuerpo + b'endstream'
        out, pos = bytearray(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'), {}
        for k in sorted(objs):
            pos[k] = len(out)
            out += b'%d 0 obj\n' % k + objs[k] + b'\nendobj\n'
        xref = len(out)
        out += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1) + b''.join(b'%010d 00000 n \n' % pos[k] for k in sorted(objs))
        out += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objs) + 1, xref)
        return bytes(out)


def tabla(titulo, subtitulos, columnas, filas, pie, vacio='No hay registros.'):
    """columnas: [(nombre, ancho)]; filas: listas de textos. Devuelve los bytes del PDF."""
    pdf, x0 = Pdf(), 40
    total = sum(w for _, w in columnas)
    pdf.pagina()
    y = 40.0
    pdf.rect(x0, y, 4, 22, ACENTO)
    pdf.texto(x0 + 12, y + 16, texto_pdf(titulo), 17, True)
    y += 34
    for s in subtitulos:
        pdf.texto(x0, y + 8, texto_pdf(s), 9, False, SUAVE)
        y += 13
    y += 8

    def cabecera():
        nonlocal y
        pdf.rect(x0, y, total, 20, ACENTO)
        x = x0
        for nombre, w in columnas:
            pdf.texto(x + 5, y + 13.5, texto_pdf(nombre.upper()), 7.5, True, (1, 1, 1))
            x += w
        y += 20
    cabecera()
    for i, fila in enumerate(filas):
        partes = [pdf.partir(texto_pdf(c), w - 10, 8) for c, (_, w) in zip(fila, columnas)]
        alto = max(len(p) for p in partes) * 10 + 8
        if y + alto > Pdf.H - 50:
            pdf.pagina()
            y = 40.0
            cabecera()
        if i % 2:
            pdf.rect(x0, y, total, alto, FONDO)
        x = x0
        for (_, w), lineas in zip(columnas, partes):
            for j, l in enumerate(lineas):
                pdf.texto(x + 5, y + 11 + j * 10, l, 8)
            x += w
        pdf.linea(x0, x0 + total, y + alto, LINEA)
        y += alto
    if not filas:
        pdf.texto(x0 + 5, y + 16, texto_pdf(vacio), 9, False, SUAVE)
    n = len(pdf.paginas)
    for i in range(n):
        pdf.actual = i
        pdf.linea(x0, Pdf.W - 40, Pdf.H - 34, LINEA)
        pdf.texto(x0, Pdf.H - 22, texto_pdf(pie), 8, False, SUAVE)
        t = texto_pdf('Página %d de %d' % (i + 1, n))
        pdf.texto(Pdf.W - 40 - pdf.ancho(t, 8), Pdf.H - 22, t, 8, False, SUAVE)
    return pdf.salida()
