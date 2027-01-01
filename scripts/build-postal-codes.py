"""Writes src/lib/geo/postal-codes-de.ts from the GeoNames file: python scripts/build-postal-codes.py DE.txt src/lib/geo/postal-codes-de.ts"""
import sys,collections
rows=collections.OrderedDict()
for l in open(sys.argv[1],encoding='utf8'):
    c=l.rstrip('\n').split('\t')
    if len(c)<11 or not (len(c[1])==5 and c[1].isdigit()) or not c[9]: continue
    # A code of its own of a bank or an authority carries no region code: named by its district.
    rows.setdefault(c[1],[]).append((c[2] if c[6] else c[7],float(c[9]),float(c[10])))
out=[]
for plz in sorted(rows):
    r=rows[plz]; n=len(r)
    names=collections.Counter(x[0] for x in r); name=names.most_common(1)[0][0].replace('|','/').replace(';',',')
    out.append(f"{plz};{name};{sum(x[1] for x in r)/n:.4f};{sum(x[2] for x in r)/n:.4f}")
print(len(out)); 
body='|'.join(out)
assert '`' not in body and '\\' not in body and '${' not in body
open(sys.argv[2],'w',encoding='utf8',newline='\n').write('''// German postal codes: code;place;latitude;longitude, joined by "|".
// Source: GeoNames, https://download.geonames.org/export/zip/DE.zip, fetched
// 2026-12-31, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
// Changed: one entry per code (mean position of its places). Written by
// scripts/build-postal-codes.py; not edited by hand.
export const POSTAL_CODES_DE =
  "'''+body.replace('"',"'")+'";\n')
