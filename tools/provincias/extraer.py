"""Saca de los GeoPackage del IGN el borde de la isla o pieza mayor de cada provincia → bordes.json.
Uso: python3 tools/provincias/extraer.py px.gpkg py.gpkg
Origen: CartoBase ANE 1:3.000.000, © Instituto Geográfico Nacional (CC BY 4.0), capas se89_3_admin_prov_a_x / _y,
descargadas de https://github.com/rOpenSpain/mapSpain/tree/sianedata/dist"""
import json, sqlite3, struct, sys, os

def rings(blob):
    flags = blob[3]; o = 8 + [0, 32, 48, 48, 64][(flags >> 1) & 7]
    def geom(o):
        e = '<' if blob[o] else '>'; t, = struct.unpack_from(e + 'I', blob, o + 1); o += 5; d = 2 + (t // 1000 in (1, 2)) + 2 * (t // 1000 == 3); t %= 1000
        n, = struct.unpack_from(e + 'I', blob, o); o += 4; out = []
        for k in range(n):
            if t == 6: r, o = geom(o); out += r
            else:
                m, = struct.unpack_from(e + 'I', blob, o); o += 4; v = struct.unpack_from(f'{e}{m * d}d', blob, o); o += 8 * m * d
                if k == 0: out.append([(round(v[q * d], 4), round(v[q * d + 1], 4)) for q in range(m - 1)])
        return out, o
    return geom(o)[0]

area = lambda r: abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:] + r[:1])))
out = {}
for f in sys.argv[1:]:
    c = sqlite3.connect(f); t, = c.execute('select table_name from gpkg_contents').fetchone()
    for i, name, g in c.execute(f'select id_prov, rotulo, geom from "{t}" where fecha_baja is null'):
        rs = sorted(rings(g), key=area, reverse=True)
        out[i] = {'rotulo': name, 'piezas': len(rs), 'parte': round(area(rs[0]) / sum(map(area, rs)), 3), 'borde': rs[0], 'islas': [r for r in rs[1:] if area(r) > 0.004]}
json.dump(dict(sorted(out.items())), open(os.path.join(os.path.dirname(__file__), 'bordes.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
for i, p in sorted(out.items()): print(i, p['rotulo'], len(p['borde']), 'puntos', p['parte'], len(p['islas']))
