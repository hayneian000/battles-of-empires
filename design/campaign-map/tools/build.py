import json,math,subprocess
from shapely.geometry import shape,box,Polygon,LineString,MultiLineString,Point
from shapely.ops import unary_union,transform
from shapely import set_precision,coverage_simplify
from pyproj import Transformer
def make_valid(g): return g if g.is_valid else g.buffer(0)
G='../sources/'
P=Transformer.from_crs('EPSG:4326','+proj=lcc +lat_1=31 +lat_2=44 +lat_0=38 +lon_0=-78 +R=6371000',always_xy=True).transform
def pr(g): return transform(lambda x,y:tuple(c/2000*(1 if i==0 else -1) for i,c in enumerate(P(x,y))),g)
def pt(lon,lat):
    x,y=P(lon,lat); return round(x/2000,1),round(-y/2000,1)
js="const t=require('topojson-client'),d=require('us-atlas/counties-10m.json');process.stdout.write(JSON.stringify(t.feature(d,d.objects.counties)))"
C=json.loads(subprocess.check_output(['node','-e',js],cwd=G))['features']
def f(s): return set(s.split())
NYR={'HA':None,'CH':f('019 031 033 089 113 115'),'UH':f('001 093 091 083 021 039 095 057 035 043 041 077 025'),'NY':f('071 087 079 119 005 061 047 081 085 059 103 027 111 105')}
def reg(fips,x,y):
    s,c=fips[:2],fips[2:]
    if s in('25','23','33'):return 'NE'
    if s in('09','44'):return 'CT'
    if s=='50':return 'CH'
    if s=='36':
        for k in('CH','UH','NY'):
            if c in NYR[k]:return k
        return 'HA'
    if s=='34':return 'NJ'
    if s=='10':return 'PE'
    if s=='42':
        if c in f('123 083 105 117 053 047 023 049 039 121 031 065'):return 'HA'
        if c in f('019 073 085'):return 'HA'
        if c in f('003 129 125 059 051 007 005 063 021 111'):return 'FO'
        return 'PE'
    if s=='24':return 'FO' if c=='023' else 'VB' if c in('001','043') else 'CB'
    if s=='11':return 'CB'
    if s=='51':return 'VB' if x<-78.35-(38.9-y)*0.42 else 'CB'
    if s=='54':
        if x>-79.35:return 'VB'
        if y<38.45 and x>-80.75:return 'VB'
        return 'FO'
    if s=='37':return 'CK' if x<-82.25 else 'CC' if x<-79.45 else 'NC'
    if s=='45':return 'CK' if c in f('073 077 007 045') else 'CC' if y>33.95 and x<-80.3 else 'SC'
    if s=='13':
        if c in f('317 181 105 221 265 301 189 073 245 033 163 125 165 251 107 043 031 109 103 029 051 179 183 191 267 305 127 039 025 049 147 119 195 011'):return 'GA' if c not in f('011') else 'CK'
        if y>34.15:return 'CK'
        return 'MU'
    if s=='47':
        if c in f('163 179 019 091 171 073 059'):return 'VB'
        if x<-88.05:return 'CI'
        if x<-85.25:return 'KY'
        return 'CK'
    if s=='21':return 'CI' if c in f('007 035 039 075 083 105 145 157') else 'KY'
    if s=='39':
        if c in f('029 099 155 151 133 019'):return 'LE'
        if y>40.72:return 'DT'
        return 'LE' if x>-82.25 else 'SH'
    if s=='01':
        if y<31.35:return 'WF'
        if y>34.2 and x>-86.6:return 'CK'
        if y>33.9:return 'CI' if x<-86.6 else 'MU'
        return 'CW' if x<-87.55 else 'MU'
    if s=='28':
        if y<31.2 or c in f('001 021 063 149 157'):return 'WF'
        return 'CI' if y>33.75 else 'CW'
    if s=='22':return 'WF' if c in f('033 037 125 063 091 105 117 103') else 'SP'
    if s=='05':return 'SP'
    if s=='29':return 'UL'
    if s=='12':return 'WF' if x<-85.05 else 'EF'
    if s=='17':return 'IL'
    if s=='18':return 'IL' if y<40.3 else 'DT'
    if s=='26':return 'DT' if y<46 and x>-86.95 else 'x'
    return 'x'
B=box(-100,9,-50,54)
R={};
lakes=json.load(open(G+'ne/ne_10m_lakes.geojson'))['features']
keep=['Champlain','George','Ontario','Erie','Huron','Michigan','Superior','Saint Clair','Oneida','Cayuga','Seneca Lake','Winnipesaukee','Moosehead','Okeechobee','Georgian','Simcoe','North Channel','Saginaw Bay','Saint-Jean','Green Bay','Whitefish Bay','St. Marys River']
L=[make_valid(shape(z['geometry'])) for z in lakes if z['geometry'] and any(k in (z['properties'].get('name') or '') for k in keep)]
L=unary_union([z for z in L if z.intersects(B)])
for c in C:
    fp=str(c['id']).zfill(5)
    if fp[:2] in('02','15') or int(fp[:2])>56:continue
    g=make_valid(shape(c['geometry']))
    if not g.intersects(B):continue
    p=g.representative_point();R.setdefault(reg(fp,p.x,p.y),[]).append(g)
R={k:unary_union(v) for k,v in R.items()}
R['x']=R['x'].intersection(B);R['SP']=R['SP'].intersection(B);R['UL']=R['UL'].intersection(B)
land=unary_union([make_valid(shape(z['geometry'])).intersection(B) for z in json.load(open(G+'ne/ne_10m_land.geojson'))['features'] if shape(z['geometry']).intersects(B)])
prov={}
for z in json.load(open(G+'ne/ne_10m_admin_1_states_provinces.geojson'))['features']:
    if z['properties'].get('admin')=='Canada':prov[z['properties']['name']]=make_valid(shape(z['geometry']))
can=unary_union(list(prov.values())).intersection(B)
us=unary_union(list(R.values()))
can=can.difference(us.buffer(0.004))
ns=unary_union([prov['Nova Scotia'],prov['New Brunswick'],prov['Prince Edward Island']]).difference(us)
nfl=unary_union([p for p in getattr(prov['Newfoundland and Labrador'],'geoms',[]) if p.representative_point().y<51.75 and p.representative_point().x>-59.6])
qcp=Polygon([(-74.9,44.9),(-74.6,45.75),(-73.6,46.35),(-72.6,46.85),(-71.4,47.15),(-70.3,47.75),(-69.2,48.4),(-68.3,49.0),(-66.8,48.6),(-68.6,47.9),(-69.9,47.0),(-70.35,46.3),(-70.3,45.5),(-71.3,44.7),(-74.9,44.7)])
qc=can.intersection(qcp).difference(ns)
cutp=Polygon([(-80,40),(-72.75,40),(-72.35,46.2),(-72.9,47.5),(-80,50)])
R['MT'],R['QC'],R['NS']=qc.intersection(cutp),qc.difference(cutp),ns
R['NF']=nfl
R['xc']=can.difference(qc).difference(ns).difference(nfl.buffer(.01))
# the islands. Each entry: region, country, places in it (None: all)
CAR=[('BA','The Bahamas',None),('BA','Turks and Caicos Islands',None),('JA','Jamaica',None),('JA','Cayman Islands',None),('SD','Haiti',None),('DO','Dominican Republic',None),
 ('CE','Cuba',f('Camagüey Holguín Granma Guantánamo')|{'Las Tunas','Santiago de Cuba'}),('CE','US Naval Base Guantanamo Bay',None),('CU','Cuba',0),('PR','Puerto Rico',None),
 ('DV','United States Virgin Islands',None),('LI','British Virgin Islands',None),('LI','Anguilla',None),('SE','Saint Martin',None),('SE','Sint Maarten',None),('FA','Saint Barthelemy',None),
 ('LI','Antigua and Barbuda',None),('LI','Saint Kitts and Nevis',None),('LI','Montserrat',None),('SE','Netherlands',{'St. Eustatius'}),('FA','France',{'Guadeloupe'}),('WI','Dominica',None),('FA','France',{'Martinique'}),('FA','Saint Lucia',None),
 ('WI','Saint Vincent and the Grenadines',None),('WI','Grenada',None),('WI','Trinidad and Tobago',{'Eastern Tobago','Western Tobago'}),('BB','Barbados',None),('BM','Bermuda',None)]
adm={}
for z in json.load(open(G+'ne/ne_10m_admin_1_states_provinces.geojson'))['features']:
    if z['properties']['admin'] in {c for _,c,_ in CAR}:adm.setdefault(z['properties']['admin'],{})[z['properties'].get('name')]=make_valid(shape(z['geometry']))
# small islands are drawn larger than life, or a town would not fit on them: scale, shift in map units
GROW={'Antigua and Barbuda':(1.7,0,0),'Saint Kitts and Nevis':(1.7,0,0),'Montserrat':(1.4,0,0),'St. Eustatius':(3.2,-9,-9),'Guadeloupe':(1.25,0,-3),'Dominica':(1.4,0,0),'Martinique':(1.3,0,0),'Saint Lucia':(1.45,0,0),
 'Saint Vincent and the Grenadines':(1.6,0,0),'Grenada':(1.7,0,0),'Barbados':(1.6,0,0),'Bermuda':(3.4,0,0),'New Providence':(1.8,0,0),'Saint Croix':(1.7,0,0)}
from shapely.affinity import scale as sc_,translate as tr_
isl={}
def grown(g,n):
    k,a,b=GROW[n];g=pr(g)
    if n=='Bermuda':g=g.buffer(.5)
    return tr_(sc_(g,k,k,origin='centroid'),a,b)
used=set()
for r,c,w in CAR:
    P_=adm[c];ks=[k for k in P_ if (w is None or w==0 and (c,k) not in used or w and k in w)];used|={(c,k) for k in ks}
    one=[k for k in ks if k in GROW];rest=[k for k in ks if k not in GROW]
    for k in one:isl.setdefault(r,[]).append(grown(P_[k],k))
    if rest:
        g=unary_union([P_[k] for k in rest])
        if c in GROW:
            for p in ([g] if g.geom_type=='Polygon' else [unary_union([q for q in g.geoms if q.distance(max(g.geoms,key=lambda z:z.area))<.25]),*[q for q in g.geoms if q.distance(max(g.geoms,key=lambda z:z.area))>=.25]]):isl.setdefault(r,[]).append(grown(p,c) if p.area>.004 or c=='Bermuda' else pr(p))
        else:isl.setdefault(r,[]).append(pr(g))
isl={k:unary_union([make_valid(g) for g in v]) for k,v in isl.items()}
R['xs']=land.intersection(Polygon([(-100,9),(-100,25.9),(-96.5,25.9),(-86,22.5),(-82,16),(-78,13),(-62.6,13),(-62.4,10.95),(-60.8,10.95),(-60.8,9)])).difference(us.buffer(.02))
for k in isl:R[k]=None
# cut lakes, project, simplify as coverage
ids=[k for k in R]
def polys(g):
    if g.geom_type=='Polygon':return [g]
    return [p for q in getattr(g,'geoms',[]) for p in polys(q)]
from shapely.geometry import MultiPolygon
gs=[]
cn={'MT','QC','NS','xc','NF','xs'}|set(isl)
raw={k:MultiPolygon([p for p in polys(set_precision(isl[k] if k in isl else make_valid(pr(R[k])),.02)) if p.area>.5]) for k in ids}
us_i=[k for k in ids if k not in cn]
try: sm=dict(zip(us_i,coverage_simplify([raw[k] for k in us_i],2.0)))
except Exception as e:
    print('coverage fallback',e); sm={k:raw[k].simplify(.5) for k in us_i}
for k in cn: sm[k]=raw[k].simplify(.8)
gs=[sm[k] for k in ids]
out={}
Lp=make_valid(pr(L)).simplify(.5)
def path(g,minA=1.2):
    s=''
    for p in polys(g):
        if p.area<minA:continue
        for r in [p.exterior]+[i for i in p.interiors if Polygon(i).area>1.5]:
            c=[(round(x,1),round(y,1)) for x,y in r.coords]
            s+='M'+'L'.join(f'{x:g} {y:g}' for x,y in c[:-1])+'Z'
    return s
shp=dict(zip(ids,gs))
for k in ids: out[k]=path(make_valid(shp[k]),0.8 if k in('NY','CT','NE') else 1.5)
rv=[]
want=f('St.Lawrence Richelieu')
names={'St. Lawrence','Richelieu','Hudson','Mohawk','Connecticut','Delaware','Susquehanna','W. Branch Susquehanna','Potomac','James','Roanoke','Cape Fear','Santee','Congaree','Broad','Great Pee Dee','Yadkin','Catawba','Wateree','Savannah','Tugaloo','Altamaha','Ocmulgee','Oconee','Ohio','Allegheny','Monongahela','Tennessee','Holston','Cumberland','Kentucky','Kanawha','New','Scioto','Muskingum','Tuscarawas','Wabash','Mississippi','Missouri','Illinois','Alabama','Coosa','Tallapoosa','Tombigbee','Chattahoochee','Flint','Apalachicola','Pearl','Saint Johns','St. Marys','Red','Kennebec','Penobscot','Merrimack','Ottawa','Niagara','St. Clair','Maumee','Great Miami','Yazoo','Rappahannock','Schuylkill','Neuse','Genesee','Arkansas','White','Saint John','Shenandoah','French Broad','Clinch','Escambia','Chaudière','Juniata'}
seen=set();lines={}
for fn in('ne_10m_rivers_lake_centerlines','ne_10m_rivers_north_america'):
    for z in json.load(open(G+'ne/'+fn+'.geojson'))['features']:
        n=z['properties'].get('name')
        if not z['geometry'] or not z['geometry']['coordinates']:continue
        if n and n not in names:continue
        if not n:
            if fn!='ne_10m_rivers_lake_centerlines':continue
        try:g=shape(z['geometry'])
        except:continue
        g=g.intersection(B)
        if g.is_empty:continue
        if n is None and not (z['properties'].get('scalerank') or 9)<=8:continue
        lines.setdefault(n or '-',[]).append(g)
        
big={'St. Lawrence','Hudson','Ohio','Mississippi','Tennessee','Delaware','Susquehanna','Missouri','Connecticut','Potomac','Savannah','Richelieu','Mohawk','Cumberland'}
from shapely.ops import linemerge
for n,g in lines.items():
    u=unary_union(g); u=pr(u).difference(Lp)
    s=''
    parts=[u] if u.geom_type=='LineString' else [q for q in getattr(u,'geoms',[]) if q.geom_type=='LineString']
    if len(parts)>1:
        m=linemerge(parts);parts=[m] if m.geom_type=='LineString' else list(m.geoms)
    for q in parts:
        q=q.simplify(.7)
        if q.length<3:continue
        s+='M'+'L'.join(f'{round(x,1):g} {round(y,1):g}' for x,y in q.coords)
    if s:rv.append([n,2 if n in big else 1,s])
json.dump({'reg':out,'lakes':path(Lp,3),'rivers':rv},open('geo.json','w'),separators=(',',':'))
# touching pairs
import itertools
tc=[(a,b,round(raw[a].buffer(.6).intersection(raw[b]).area)) for a,b in itertools.combinations(ids,2) if raw[a].buffer(.6).intersection(raw[b]).area>4]
print(sorted(tc)); print({k:len(v) for k,v in out.items()}, len(json.dumps(rv)),[r[0] for r in rv])
print('missing',names-set(lines))
for n in[('NW',(-94,49)),('SE',(-62,27)),('NE',(-62,49)),('SW',(-94,28))]:print(n[0],pt(*n[1]))
exec(open('meta.py').read())
