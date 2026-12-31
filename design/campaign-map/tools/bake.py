"""Bakes the 3D map in ../map from real elevation, coast, river and region data."""
import sys,json,base64,numpy as np,cv2,io,contextlib,os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
ns={}
with contextlib.redirect_stdout(io.StringIO()):
    exec(open('build.py').read(),ns)
raw,lines,prj=ns['raw'],ns['lines'],ns['pr'];M=ns['M'];T=ns['T']
from shapely.geometry import MultiPolygon,Polygon
from pyproj import Transformer
from scipy import ndimage as nd
from skimage.segmentation import watershed
X0,X1,Y0,Y1=-760,1160,-880,1500
W=2850;S=W/(X1-X0);H=int(round((Y1-Y0)*S));print(W,H,S)
rng=np.random.default_rng(1776)
def polys(g):
    return [g] if g.geom_type=='Polygon' else [p for q in getattr(g,'geoms',[]) for p in polys(q)]
def px(c):return np.round((np.array(c)[:,:2]-[X0,Y0])*S*16).astype(np.int32)
def fill(g,img,v):
    for p in polys(g):
        cv2.fillPoly(img,[px(p.exterior.coords)]+[px(i.coords) for i in p.interiors],v,shift=4)
play=[k for k in M if M[k][6]<=1];ids=play+[k for k in raw if k not in play]
idm=np.zeros((H,W),np.uint8)
for i,k in enumerate(ids):fill(raw[k],idm,i+1)
lk=np.zeros((H,W),np.uint8);fill(prj(ns['L']),lk,1)
land=(idm>0)&(lk==0)
land=nd.binary_opening(land,iterations=1)|(land&(idm==0))
land=land.astype(bool);lab,n=nd.label(land);sz=nd.sum(land,lab,range(1,n+1));land&=np.isin(lab,1+np.where(sz>14)[0])
# elevation
inv=Transformer.from_crs(ns['Transformer'].from_crs('EPSG:4326','+proj=lcc +lat_1=31 +lat_2=44 +lat_0=38 +lon_0=-78 +R=6371000',always_xy=True).target_crs,'EPSG:4326',always_xy=True)
gx,gy=np.meshgrid((np.arange(W)+.5)/S+X0,(np.arange(H)+.5)/S+Y0)
lon,lat=inv.transform(gx*2000,-gy*2000)
dem=cv2.imread('../sources/elevation.jpg',0).astype(np.float32);dem=cv2.GaussianBlur(dem,(0,0),.7)
dem=(dem-23.6)*29.
e=cv2.remap(dem,((lon+180)/360*4096-.5).astype(np.float32),((90-lat)/180*2048-.5).astype(np.float32),cv2.INTER_CUBIC)
e=cv2.GaussianBlur(np.clip(e,0,None),(0,0),2.5)
print('max elev',e.max(),np.percentile(e[land],[50,90,99]))
def noise(sx,sy,ang=0,oct=4,seed=0):
    r=np.random.default_rng(seed);o=np.zeros((H,W),np.float32);a=1;tot=0
    c,s=np.cos(ang),np.sin(ang);u=gx*c+gy*s;v=-gx*s+gy*c
    for i in range(oct):
        g=r.random((512,512)).astype(np.float32);f=2**i
        o+=a*cv2.remap(g,((u/sx*f)%511).astype(np.float32),((v/sy*f)%511).astype(np.float32),cv2.INTER_CUBIC);tot+=a;a*=.5
    return o/tot
mtn=np.clip((e-230)/600,0,1);rel=cv2.GaussianBlur(np.clip(e-cv2.GaussianBlur(e,(0,0),40),0,None),(0,0),6);rel=np.clip(rel/260,0,1);mt=np.clip(mtn*.55+rel*.75,0,1)*(e>120)
ridge=1-np.abs(noise(34,9,np.deg2rad(-42),4,3)*2-1)*2.1;ridge=np.clip(ridge,0,1)
ridn=1-np.abs(noise(15,13,0,4,5)*2-1)*2.1;ridn=np.clip(ridn,0,1)
north=np.clip((-gy-170)/90,0,1);R=ridge*(1-north)+ridn*north
h=np.clip(e,0,2200)/1000*9.5+mt*(R**1.4)*11+noise(28,28,0,4,8)*1.0+mt*noise(5,5,0,3,9)*1.6
# rivers
big=ns['big'];riv=np.zeros((H,W),np.uint8);rb=np.zeros((H,W),np.uint8)
def lns(g):return [g] if g.geom_type=='LineString' else [q for z in getattr(g,'geoms',[]) for q in lns(z)]
small={'Mohawk','Richelieu','Savannah','James','Kentucky','Cumberland','Tennessee','Allegheny','Monongahela','Santee','Altamaha','Alabama','Tombigbee','Chattahoochee','Kennebec','Penobscot','Merrimack','Roanoke','Cape Fear','Yadkin','Great Pee Dee','Catawba','Wabash','Illinois','Scioto','Muskingum','Kanawha','Schuylkill','Rappahannock','Holston','W. Branch Susquehanna','Shenandoah','Missouri','Ottawa','Red','Arkansas','Flint','Oconee','Ocmulgee','Saint Johns','Genesee','Pearl','Neuse','Broad','Congaree','Wateree','New','Tallapoosa','Apalachicola','Coosa','Clinch','Great Miami','Maumee','Yazoo','Saint John','Chaudière','Juniata','White','-'}
from shapely.geometry import LineString as LS
lines['James']=[LS([(-79.9,37.75),(-79.4,37.55),(-78.8,37.55),(-78.2,37.73),(-77.45,37.53),(-77.2,37.3)])]
for n,gs in lines.items():
    for g in gs:
        for q in lns(prj(g)):
            p=px(q.coords)
            if n in big:cv2.polylines(rb,[p],False,255,2,cv2.LINE_AA,4)
            elif n in small and n!='-':cv2.polylines(riv,[p],False,255,1,cv2.LINE_AA,4)
cin0=nd.distance_transform_edt(land)
_,near0=nd.distance_transform_edt(land,return_indices=True)
from shapely.ops import linemerge,unary_union
for n,gs in lines.items():
    if n=='-':continue
    u=unary_union([prj(g) for g in gs]);u=u if u.geom_type=='LineString' else linemerge([q for q in lns(u)])
    for q in lns(u):
        if q.length<25 and n not in('James',):continue
        c=np.array(q.coords)[:,:2];E=[]
        for p in(c[0],c[-1]):
            X,Y=int((p[0]-X0)*S),int((p[1]-Y0)*S)
            if 0<=X<W and 0<=Y<H and land[Y,X] and 1.5<cin0[Y,X]<34:E.append((cin0[Y,X],p,X,Y))
        if E:
            _,p,X,Y=min(E,key=lambda e:e[0]);t=(near0[1][Y,X],near0[0][Y,X])
            if n in('Hudson',):t=(int((ns['pt'](-74.02,40.70)[0]-X0)*S),int((ns['pt'](-74.02,40.70)[1]-Y0)*S))
            m=((X+t[0])/2+3,(Y+t[1])/2)
            cv2.polylines(rb if n in big else riv,[np.array([[X,Y],m,t],np.float32).astype(np.int32)],False,255,2 if n in big else 1,cv2.LINE_AA)
rmask=(rb>90);smask=(riv>90)
db=nd.distance_transform_edt(~rmask)/S;ds=nd.distance_transform_edt(~smask)/S
rd=np.minimum(db-.3,ds)                      # river distance, 0 at centre
rd=np.clip(rd,0,None)
# province borders: grow cores so borders settle on rivers and ridges
far=(lat>53.6)
idm=np.where(far&(idm==0),ids.index('x')+1,idm).astype(np.uint8);land|=far
I=lambda k:ids.index(k)+1
z=np.isin(idm,[I('WF'),I('CW'),I('MU')])&(lon>-90.75)&(lon<-85.0)
wl=lat<31.22+.13*np.sin(lon*5)+.08*np.sin(lon*11+1)
idm=np.where(z&wl,I('WF'),np.where(z&~wl&(idm==I('WF')),np.where(lon>-87.9,I('MU'),I('CW')),idm)).astype(np.uint8)
z=np.isin(idm,[I('SC'),I('CC')])&(lat<34.95)&(lon>-82.6)&~((idm==I('CC'))&(lat>35.0))
sl=lat>34.0+np.clip(lon+80.7,0,9)*.85+.06*np.sin(lon*9)
z&=~((lon>-79.7)&(lat>34.82));idm=np.where(z,np.where(sl,I('CC'),I('SC')),idm).astype(np.uint8)
idl=np.where(land,idm,0);
mark=np.zeros_like(idm,np.int32);orig=np.full((H,W),1e9,np.float32)
for i in range(1,len(ids)+1):
    a=idl==i
    if not a.any():continue
    oth=(idl>0)&~a
    if not oth.any():continue
    d=nd.distance_transform_edt(~oth)/S
    mark[a&(d>min(8 if M.get(ids[i-1],['','x'])[1]=='US' else 14,.42*d[a].max()))]=i;orig=np.where(a,np.minimum(orig,d),orig)
rn=cv2.GaussianBlur(h,(0,0),2);rn=np.clip((rn-cv2.GaussianBlur(h,(0,0),22))/6,0,1)
cost=1.0*np.exp(-(db/1.1)**2)+.75*np.exp(-(ds/.9)**2)+.55*rn+.22*np.exp(-orig/6)
cost=cv2.GaussianBlur(cost.astype(np.float32),(0,0),1.6)
ws=watershed(cost,mark,mask=land)
ws=np.where(land&(ws==0),idl,ws)
best=np.zeros((H,W),np.float32);out=np.zeros((H,W),np.uint8)
for i in range(1,len(ids)+1):
    a=(ws==i).astype(np.float32)
    if a.max()==0:continue
    b=cv2.GaussianBlur(a,(0,0),3.2);m=b>best;out[m]=i;best[m]=b[m]
pid=out                                        # extends past the coast, land mask cuts it
def owner(i):
    k=ids[i-1] if i else None
    return M[k][1] if k in play else ('GB2' if k in() else 'none')
own=['']+[owner(i) for i in range(1,len(ids)+1)];on=sorted(set(own));oi=np.array([on.index(o) for o in own],np.uint8)[pid]
# world beyond play is one block
pp=np.where(pid>len(play),len(play)+1,pid)
lp=np.where(land,pp,0)
# settlements: nudged ashore and into their own province, then each province is shared out by travel time
play_main={M[k][3] for k in play}
cin_=nd.distance_transform_edt(land)/S
tw=[dict(n=t[0],x=ns['pt'](t[1],t[2])[0],y=ns['pt'](t[1],t[2])[1],k=t[3],r=t[4]) for t in T if t[5]<=1]
for t in tw:
    X=int((t['x']-X0)*S);Y=int((t['y']-Y0)*S);want=ns['IN'].get(t['n']);G=24
    pdin=nd.distance_transform_edt(pid==play.index(want)+1)/S if want else None
    if not land[Y,X] or cin_[Y,X]<1.6 or (want and pdin[Y,X]<2.6):
        yy,xx=np.mgrid[max(0,Y-G):min(H,Y+G+1),max(0,X-G):min(W,X+G+1)];good=cin_[yy,xx]>1.8
        if want:good&=pdin[yy,xx]>2.6
        if good.any():
            j=np.argmin(np.where(good,(yy-Y)**2+(xx-X)**2,1e9));X,Y=int(xx.flat[j]),int(yy.flat[j]);t['x'],t['y']=round(float(X/S+X0),1),round(float(Y/S+Y0),1)
    i=pid[Y,X];t['p']=play[i-1] if 0<i<=len(play) else ''
    if want:assert t['p']==want,(t['n'],t['p'],want)
    if t['n'] in play_main:t['m']=1
from skimage.graph import MCP_Geometric
reg=np.zeros((H,W),np.uint8);k_=0
wob=noise(26,26,.4,3,77)
for i,k in enumerate(play):
    L=[t for t in tw if t['p']==k and 'empty' not in t['n'] and t['n']!='Niagara'];assert sum('m' in t for t in L)==1,(k,[t['n'] for t in L])
    m=pid==i+1;ys,xs=np.nonzero(m);y0,y1,x0,x1=ys.min(),ys.max()+1,xs.min(),xs.max()+1
    c=(1+5*cost[y0:y1,x0:x1]+1.6*wob[y0:y1,x0:x1]).astype(np.float32);c[~land[y0:y1,x0:x1]]+=5;c[~m[y0:y1,x0:x1]]=9
    best=np.full(c.shape,np.inf);who=np.zeros(c.shape,np.uint8)
    for t in L:
        k_+=1;t['id']=k_;d,_=MCP_Geometric(c).find_costs([(int((t['y']-Y0)*S)-y0,int((t['x']-X0)*S)-x0)]);d=d/(1.12 if 'm' in t else 1)
        u=d<best;best[u]=d[u];who[u]=k_
    b_=np.zeros(c.shape,np.float32);o_=who.copy()
    for t in L:
        g=cv2.GaussianBlur((who==t['id']).astype(np.float32),(0,0),3.2);u=g>b_;o_[u]=t['id'];b_[u]=g[u]
    for t in L:                               # stray patches join the neighbour they touch
        lb,n=nd.label((o_==t['id'])&m[y0:y1,x0:x1]&land[y0:y1,x0:x1]);home=lb[int((t['y']-Y0)*S)-y0,int((t['x']-X0)*S)-x0]
        for q in range(1,n+1):
            if q==home:continue
            z=lb==q;ring=nd.binary_dilation(z,iterations=2)&~z&m[y0:y1,x0:x1]&land[y0:y1,x0:x1];v=o_[ring];v=v[v!=t['id']]
            if len(v):o_[z]=np.bincount(v).argmax()
    mm=m[y0:y1,x0:x1];reg[y0:y1,x0:x1][mm]=o_[mm]
t=next(t for t in tw if t['n']=='Niagara');k_+=1;t['id']=k_;t['o']='GB';reg[(np.hypot(gx-t['x'],gy-t['y'])<10)&(pid==play.index('HA')+1)]=k_
print('settlements',k_);assert k_<=126
def edge(a):
    m=np.zeros((H,W),bool);v=(a[:,1:]!=a[:,:-1]);m[:,1:]|=v;m[:,:-1]|=v;v=(a[1:]!=a[:-1]);m[1:]|=v;m[:-1]|=v;return m
near=nd.binary_dilation(land,iterations=5)
def sdf(m):return cv2.GaussianBlur((nd.distance_transform_edt(~m)/S).astype(np.float32),(0,0),1.0)
pd=sdf(edge(pp)&near);nd_=sdf(edge(np.where(pid>len(play),99,oi))&near);sd=sdf(edge(reg)&near)
cin=nd.distance_transform_edt(land)/S;cout=nd.distance_transform_edt(~land)/S
coast=cv2.GaussianBlur((cin-cout).astype(np.float32),(0,0),1.1)
# sea sits at 0
# softer mountains: same height, rounded crests, broad slopes (borders above still use the old ridges)
h0=h.copy();G2=lambda x,u:cv2.GaussianBlur(x.astype(np.float32),(0,0),u*S)
def soft(n):
    v=np.abs(n*2-1)*2.1;return 1-np.clip(np.sqrt(v*v+.09)-.3,0,1)       # rounded crest, not a knife edge
r1=soft(noise(46,15,np.deg2rad(-42),2,3));r2=soft(noise(27,23,0,2,5));R2=r1*(1-north)+r2*north;R2=R2*R2*(3-2*R2)
ms=G2(mt,4);h=G2(np.clip(e,0,2200)/1000*9.5,3)+ms*(.06+.94*R2)*11+noise(28,28,0,2,8)*1.0
h=G2(h,1.7)
zone=ms>.25;old=zone&(gx<620)&(gy>-640)&(gy<560);q=[np.percentile(h0[old],99.7),np.percentile(h[old],99.7),np.median(h0[old]),np.median(h[old])]
k=np.clip((h-q[3])/(q[1]-q[3]),0,1.15);h=np.where(zone,h+k*(q[0]-q[1]),h);h=G2(h,1.1)
P=lambda x:[round(float(v),1) for v in np.percentile(np.hypot(*np.gradient(x*1.5,1/S))[zone],[50,90,99,99.9])]
print('peaks old/new',[round(float(np.percentile(x[zone],99.7)*1.5),1) for x in(h0,h)],h0.max()*1.5,h.max()*1.5,'slope old',P(h0),'new',P(h))
h=h*(1-.26*np.clip(ms*4,0,1))
print('new peaks',round(float(np.percentile(h[zone],99.7)*1.5),1))
h=h*(1-.6*np.exp(-(rd/8.)**2))
h=np.where(land,.7+h*np.clip(cin/7,0.06,1)-1.1*np.exp(-(rd/1.3)**2)*np.clip(cin/6,0,1),-np.clip(cout/6,0,1)*3-.8)
h=cv2.GaussianBlur(h.astype(np.float32),(0,0),1.0)
h=np.where(h>0,h*1.5,h)
# ground paint
slope=np.hypot(*np.gradient(cv2.GaussianBlur(h,(0,0),1.2),1/S))
n1,n2,n3=noise(60,60,.3,5,21),noise(14,14,.9,4,22),noise(4,4,0,3,23)
north2=np.clip((-gy+150)/600,0,1)[...,None]
def C(x):return np.array([int(x[i:i+2],16) for i in(1,3,5)],np.float32)
a=C('#97994e')*(1-north2)+C('#7f914f')*north2
a=a*(1-n1[...,None]*.5)+C('#a89a55')*(n1[...,None]*.5)
trop=np.clip((gy-640)/160,0,1)[...,None]*.55;a=a*(1-trop)+C('#7f9c45')*trop   # greener in the islands
settled=np.zeros((H,W),np.float32)
for i,k in enumerate(play):
    if M[k][1]in('US','GB') or k in('SP','SD','FA','DO','CU','CE','PR','DV','SE'):settled[pid==i+1]=1
twn=np.zeros((H,W),np.float32)
for t in T:
    x,y=ns['pt'](t[1],t[2]);r={1:34,2:26,3:20}[t[4]]
    twn=np.maximum(twn,np.exp(-(np.hypot(gx-x,gy-y)/r)**2)*(1 if t[3]!='native' else .8))
low=np.clip(1-e/330,0,1)*(1-mt)
coastal=np.exp(-np.clip(cin,0,None)/70)
farm=np.clip(cv2.GaussianBlur(settled,(0,0),12)*low*(.25+.75*coastal)+twn*.9,0,1)
ne=np.clip((-gy-60)/120,0,1);sth=np.clip((gy-120)/160,0,1)
fd=np.clip(1.15-farm*.95+(n2-.5)*1.1+(n1-.5)*.7,0,1)*(slope<9)*land*(rd>1.0)*(cin>2.0)*(1-.8*np.clip((h-11.1)/7.4,0,1))
# field patches
cell=noise(3.2,3.2,.5,1,31);fc=[C('#c3b25f'),C('#9fa64e'),C('#b79d58'),C('#88994a')]
fi=np.floor(noise(7,5,.6,1,33)*7.99).astype(int)%4;fl=np.stack(fc)[fi]
fm=(np.clip((farm-.33+(n2-.5)*.5)*3,0,1)*.75)[...,None];a=a*(1-fm)+fl*fm
fg=C('#4c5f33')*(1-ne[...,None])+C('#3d5a3e')*ne[...,None];fg=fg*(1-sth[...,None]*.5)+C('#5d6a35')*sth[...,None]*.5
f=(np.clip(cv2.GaussianBlur(fd.astype(np.float32),(0,0),1.2),0,1)*.72)[...,None];a=a*(1-f)+fg*f
rk=(np.clip((slope-1.1)/1.1,0,1)*np.clip(mt*1.8,0,1)*.75)[...,None];a=a*(1-rk)+(C('#8b8068')*(.8+.4*n3[...,None]))*rk
hi=(np.clip((h-10.4)/8.9,0,1)*.62)[...,None];a=a*(1-hi)+C('#a19d84')*hi
sand=(np.exp(-(np.clip(cin,0,None)/1.7)**2)*(.35+.6*np.clip((gy+190)/200,0,1)))[...,None];a=a*(1-sand)+C('#d9c793')*sand
wet=(np.exp(-(rd/2.2)**2)*.35)[...,None];a=a*(1-wet)+C('#5f7a45')*wet
a*=(.86+.28*n3[...,None])*(.92+.16*n2[...,None])
ao=np.clip((h-cv2.GaussianBlur(h,(0,0),7))/6,-1,1);a*=(1+.22*ao)[...,None]
a=np.clip(a,0,255).astype(np.uint8)
a=cv2.xphoto.oilPainting(a[...,::-1],3,1)      # brush strokes
cv2.imwrite('../map/ground.jpg',a,[cv2.IMWRITE_JPEG_QUALITY,88])
gyy,gxx=np.gradient(h,1/S);nz=np.ones_like(h);L=np.sqrt(gxx**2+gyy**2+1)
nm=np.stack([nz/L,-gyy/L,-gxx/L],-1)           # BGR: B up, G z, R x
cv2.imwrite('../map/normal.jpg',np.clip(nm*127.5+127.5,0,255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,90])
q=lambda x,m:np.clip(x/m*255,0,255).astype(np.uint8)
cv2.imwrite('../map/lines.png',np.stack([q(rd,8),q(sd,20),q(pd,20)],-1),[cv2.IMWRITE_PNG_COMPRESSION,9])
cv2.imwrite('../map/ids.png',reg*2,[cv2.IMWRITE_PNG_COMPRESSION,9])
# mesh heights every 2 units
nx,ny=(X1-X0)//2+1,(Y1-Y0)//2+1
sx=((np.arange(nx)*2)*S-.5);sy=((np.arange(ny)*2)*S-.5);mx,my=np.meshgrid(sx,sy)
hm=cv2.remap(h,mx.astype(np.float32),my.astype(np.float32),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
cl=nd.binary_dilation(cv2.remap(land.astype(np.uint8),mx.astype(np.float32),my.astype(np.float32),cv2.INTER_NEAREST)>0,np.ones((3,3)),iterations=1);hm=np.where(cl,np.maximum(hm,.22),hm)
hq=np.clip((hm+4)*1000,0,65535).astype('<u2');print('h max',hm.max(),nx,ny)
# trees
N=560000;tx=rng.uniform(X0+4,X1-4,N*3);ty=rng.uniform(Y0+4,Y1-4,N*3)
ix=((tx-X0)*S).astype(int);iy=((ty-Y0)*S).astype(int)
den=np.where((pid>0)&(pid<=len(play)),fd,fd*.16)
ok=(rng.random(N*3)<den[iy,ix]**1.35)&land[iy,ix];ok&=((pd[iy,ix]>2.3)&(nd_[iy,ix]>4.4)&(sd[iy,ix]>1.5))|(pid[iy,ix]>len(play))
for t in tw:ok&=np.hypot(tx-t['x'],ty-t['y'])>8.6
tx,ty,ix,iy=tx[ok],ty[ok],ix[ok],iy[ok]
con=rng.random(len(tx))<np.clip(ne[iy,ix]*.65+sth[iy,ix]*.6*np.clip((700-gy[iy,ix])/150,0,1)+np.clip((h[iy,ix]-9.6)/9.6,0,.6),.06,.9)
sel=rng.permutation(len(tx))[:135000];print('trees',ok.sum(),len(sel))
offp=(pid[iy[sel],ix[sel]]>len(play))
tr=np.stack([(tx[sel]-X0)*27,(ty[sel]-Y0)*27,con[sel]*1+offp*2],-1).astype('<u2')
# labels: province name anchor and size from the shape
pv=[]
for i,k in enumerate(play):
    m=((pid==i+1)&land);d=nd.distance_transform_edt(m);
    ys,xs=np.nonzero(m);
    l,nn=nd.label(m);big1=l==(1+np.argmax(nd.sum(m,l,range(1,nn+1))));ys,xs=np.nonzero(big1)
    pts=np.stack([xs,ys],1).astype(np.float32);
    cy,cx=np.unravel_index(np.argmax(cv2.GaussianBlur((d*big1).astype(np.float32),(0,0),9)),d.shape)
    w=m[max(0,cy-8):cy+8].any(0);x=cx
    best=(0,0)
    for deg in range(-60,61,6):               # longest clear line through the middle
        t=np.deg2rad(deg);r=0;ends=[]
        for sg in(1,-1):
            s=0
            while True:
                X=int(cx+sg*s*np.cos(t));Y=int(cy+sg*s*np.sin(t))
                if not(0<=X<W and 0<=Y<H) or not big1[Y,X]:break
                s+=2
            ends.append(s)
        sc=(ends[0]+ends[1])*(1-abs(deg)/140)
        if sc>best[0]:best=(sc,deg,ends)
    sc,deg,(e1,e2)=best;t=np.deg2rad(deg);mid=(e1-e2)/2
    pv.append(dict(k=k,n=M[k][0],o=M[k][1],w=M[k][7],x=round(float((cx+mid*np.cos(t))/S+X0),1),y=round(float((cy+mid*np.sin(t))/S+Y0),1),a=deg,len=round((e1+e2)/S,1),t=round(float(d[cy,cx])*2/S,1),area=int(m.sum()/S/S)))
import people as PP;PP.check()
for t in tw:t.update(PP.people(t['n']) or {});t.update(dict(cul=PP.culture(t['n'])) if PP.culture(t['n']) else {})
# routes: drawn roads, and the movement grid armies use
W2=[('water',[(-73.55,45.5),(-73.27,45.3),(-73.33,45.0),(-73.36,44.5),(-73.40,44.1),(-73.39,43.84)]),
 ('water',[(-73.76,42.65),(-73.78,42.2),(-73.95,41.7),(-73.97,41.3),(-73.93,40.9),(-74.0,40.71)]),
 ('water',[(-73.55,45.5),(-73.1,46.05),(-72.55,46.35),(-71.9,46.65),(-71.21,46.81)]),
 ('water',[(-80.01,40.44),(-80.65,40.6),(-80.75,39.9),(-81.6,39.3),(-82.2,38.6),(-82.9,38.74),(-83.7,38.65),(-84.27,37.9)])]
def smooth(p):
    p=np.array([ns['pt'](*q) for q in p],float)
    for _ in range(3):
        a,b=p[:-1],p[1:];p=np.concatenate([p[:1],np.stack([a*.75+b*.25,a*.25+b*.75],1).reshape(-1,2),p[-1:]])
    return p
routes=[(k,smooth(l)) for k,l in ns['RO'] if k!='water']+[(k,smooth(l)) for k,l in W2]+[('ice',smooth(l)) for k,l in ns['RO'] if k=='water']
rm=np.zeros((H,W),np.uint8)
for k,p in routes:
    if k in('road','path'):cv2.polylines(rm,[px(p)],False,255 if k=='road' else 254,1,cv2.LINE_8,4)
road=cv2.GaussianBlur((nd.distance_transform_edt(rm==0)/S).astype(np.float32),(0,0),.7)
trail=cv2.GaussianBlur(((nd.distance_transform_edt(rm!=255)-nd.distance_transform_edt(rm!=254))/S).astype(np.float32),(0,0),2)
cv2.imwrite('../map/coast.png',np.stack([np.clip(128+trail*8,0,255),np.clip(road*30,0,255),np.clip(128+coast*4,0,255)],-1).astype(np.uint8),[cv2.IMWRITE_PNG_COMPRESSION,9])
CS=4;gw,gh=(X1-X0)//CS,(Y1-Y0)//CS
small_=lambda a:cv2.resize(a.astype(np.float32),(gw,gh),interpolation=cv2.INTER_AREA)
gl=small_(land)>.42;gl[:,gw-3:]=False;gh_=small_(np.maximum(h,0));gf=small_(fd)
water=~gl;lab2,_=nd.label(water,np.ones((3,3)));sea=lab2==lab2[gh-20,gw-20];gu=((ns['pt'](-88.4,29.2)-np.array([X0,Y0]))/CS).astype(int);assert lab2[gu[1],gu[0]];sea|=lab2==lab2[gu[1],gu[0]] # the Gulf is its own sea: the map's edge cuts off the way round Florida
speed=np.where(gh_>11,1.7,np.where(gh_>7,2.4,4.4-1.4*np.clip(gf*1.6,0,1)))
cls=np.zeros((gh,gw),np.uint8);rg=cv2.resize((rb>90).astype(np.uint8)*255,(gw,gh),interpolation=cv2.INTER_AREA)>18
cls[rg&gl]|=1
fast=np.zeros((gh,gw),np.uint8)
def rast(p):
    m=np.zeros((gh,gw),np.uint8);q=((p-[X0,Y0])/CS);cv2.polylines(m,[np.round((q-.5)*16).astype(np.int32)],False,1,1,cv2.LINE_8,4);return m>0
passes=[ns['pt'](a[1],a[2]) for a in ns['PS']]
for k,p in sorted(routes,key=lambda r:{'path':0,'road':1}.get(r[0],2)):
    m=rast(p);v={'road':8.6,'path':6.6}.get(k,6.5)
    sp=np.full((gh,gw),v)
    if k in('road','path'):sp=np.where(gh_>5.5,np.minimum(v,4.0 if k=='road' else 5.0),v)
    speed=np.where(m,np.maximum(speed*0+sp,0),speed);gl|=m
    if k in('water','ice'):cls[m]|=1
    if k in('road','water','ice'):fast[m]=1
    if k=='ice' or (k=='water' and p[0][1]<-380 and p[-1][1]<-280 and p[-1][1]>p[0][1]):cls[m]|=2
sea&=~gl;sea[:,gw-3:]=True;cls[sea]|=4;cls[fast>0]|=16
yy,xx=np.mgrid[0:gh,0:gw];cxx,cyy=(xx+.5)*CS+X0,(yy+.5)*CS+Y0
ch=rast(smooth([(-75.10,39.88),(-75.25,39.84),(-75.45,39.76),(-75.56,39.6),(-75.53,39.42),(-75.3,39.2)]))  # ships reach Philadelphia
for c_ in ([(-77.02,35.10),(-76.75,34.98),(-76.5,35.08),(-76.2,35.12),(-75.98,35.05),(-75.85,34.95)], # New Bern
 [(-87.21,30.38),(-87.29,30.32),(-87.3,30.15)],[(-88.02,30.66),(-88.0,30.4),(-88.03,30.1)], # Pensacola, Mobile
 [(-90.04,29.93),(-89.9,29.72),(-89.6,29.5),(-89.4,29.25),(-89.35,28.9)]):ch|=rast(smooth(c_)) # New Orleans
cls[ch]=(cls[ch]&~np.uint8(1))|4;sea|=ch
ice=np.zeros((gh,gw),np.uint8);cv2.fillPoly(ice,[np.round((np.array([ns['pt'](*q) for q in[(-72,46.2),(-64.2,45.95),(-61.4,45.6),(-60.5,47.0),(-59.3,47.6),(-58.6,49),(-56,51.6),(-56,53),(-72,53)]])-[X0,Y0])/CS).astype(np.int32)],1)
cls[(ice>0)&sea]|=2                          # the Gulf of St. Lawrence freezes
for t in tw:
    if t['k']=='port':cls[(np.hypot(cxx-t['x'],cyy-t['y'])<15)&gl]|=8
cost=np.where(gl&~sea,np.clip(100/speed*1.06,1,250),0).astype(np.uint8)
grid=dict(cs=CS,w=gw,h=gh,cost=base64.b64encode(cost.tobytes()).decode(),cls=base64.b64encode(cls.tobytes()).decode())
b=lambda z:base64.b64encode(z.tobytes()).decode()
open('../map/terrain.js','w').write('// Baked by bake.py. Elevation: NASA Blue Marble topography. Shapes: Natural Earth and US Census (public domain).\nconst MAP='+json.dumps(dict(x0=X0,y0=Y0,x1=X1,y1=Y1,nx=nx,ny=ny,ids=play,prov=pv,towns=tw,grid=grid,h=b(hq),trees=b(tr)),ensure_ascii=False,separators=(',',':'))+';\n')
print([(p['k'],p['len'],p['t'],p['a']) for p in pv]);print([(t['n'],t['p']) for t in tw])
# preview
pr=a.copy().astype(np.float32);ln=np.clip(1-pd/1.2,0,1)[...,None];pr=pr*(1-ln)+np.array([40,40,220])*ln
sun=np.clip(nm[...,2]*-.5+nm[...,1]*-.4+nm[...,0]*.75,0,1)[...,None];pr=pr*(.35+.9*sun);pr[~land]=[110,90,40]
rr=np.clip(1-rd/.9,0,1)[...,None]*land[...,None];pr=pr*(1-rr)+np.array([140,110,60])*rr
cv2.imwrite('prev.jpg',np.clip(pr,0,255).astype(np.uint8))
