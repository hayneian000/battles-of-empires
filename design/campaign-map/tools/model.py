import json,math,heapq,itertools
D=json.load(open('map-data.json'))
R1=[k for k,v in D['meta'].items() if v['s']<=1]
exec(open('meta.py').read().split('# a,b,kind,name')[0]) if 0 else None
ns={}
src=open('meta.py').read()
exec(src[src.index('T=['):src.index('# armies')],ns)
ll={t[0]:(t[1],t[2]) for t in ns['T']}
SP={'road':11,'river':11,'water':10,'path':8,'pass':6.5}
def mi(a,b):
    f1,f2=math.radians(a[1]),math.radians(b[1]);d=math.radians(a[0]-b[0])
    return 3959*math.acos(math.sin(f1)*math.sin(f2)+math.cos(f1)*math.cos(f2)*math.cos(d))
town={k:ll[D['meta'][k]['t']] for k in R1}
WET={('MT','CH'),('MT','HA')}            # frozen or closed in winter
LK=[]
for a,b,kd,nm in D['links']:
    if a in R1 and b in R1:
        m=mi(town[a],town[b])*1.25
        if nm.startswith('Minisink'):m=190
        if (a,b)==('SP','KY'):m*=1.4     # winding river
        d=m/SP[kd]+(2 if kd=='river' else 0)
        w=d*(1.5 if kd in('road','river','water') else 2)
        LK.append(dict(a=a,b=b,k=kd,n=nm,mi=round(m),d=round(d,1),w=None if (a,b) in WET else round(w,1)))
SEA=[['QC'],['NE'],['CT','NY','NJ','PE'],['CB'],['NC','SC','GA'],['EF'],['WF','SP']]
Z={r:i for i,z in enumerate(SEA) for r in z}
def sea(a,b): return 10+4*abs(Z[a]-Z[b])+(10 if (Z[a]==0)!=(Z[b]==0) else 0)
import functools
def adj(win=False,ban=(),cut=()):
    A={k:[] for k in R1}
    for l in LK:
        d=l['w'] if win else l['d']
        if d is None or l['n'] in cut or (l['a'],l['b'],l['n']) in cut or l['a'] in ban or l['b'] in ban:continue
        A[l['a']].append((l['b'],d,l));A[l['b']].append((l['a'],d,l))
    return A
@functools.lru_cache(None)
def _p(a,b,k):return _path(a,b,**dict(k))
def path(a,b,**k):
    k={x:(frozenset(v) if isinstance(v,(set,tuple)) else v) for x,v in k.items()}
    return _p(a,b,tuple(sorted(k.items())))
def _path(a,b,**k):
    A=adj(**k);q=[(0,a,[a])];s=set()
    while q:
        d,x,p=heapq.heappop(q)
        if x==b:return d,p
        if x in s:continue
        s.add(x)
        for y,c,_ in A[x]:heapq.heappush(q,(d+c,y,p+[y]))
    return None,None
if __name__=='__main__':
    print('BENCH Yorktown 39 real:',path('NY','CB'));print('Arnold 57 real:',path('NE','QC',cut=('Crown Point road','Albany road','Post road')));
    q=next(l for l in LK if l['a']=='MT' and l['b']=='CH');print('Montreal-Ti (St Johns 17 Jun-1 Jul=14)',mi(ll['Montreal'],ll['Ticonderoga'])*1.25/10,'QC-CH from Quebec',q)
    print('Charleston-NY sea ~21 real:',sea('SC','NY'))
    for l in sorted(LK,key=lambda l:l['d']):print(l['a'],l['b'],l['k'],l['mi'],l['d'],l['w'],l['n'])
    # single points of failure
    for x in R1:
        o=[k for k in R1 if k!=x];A=adj(ban=(x,));s={o[0]};st=[o[0]]
        while st:
            for y,_,_ in A[st.pop()]:
                if y not in s:s.add(y);st.append(y)
        if len(s)<len(o):print('CUT REGION',x)
    det=[]
    for l in LK:
        d,p=path(l['a'],l['b'],cut=((l['a'],l['b'],l['n']),));det.append((round(d/l['d'],1),l['n'],l['a'],l['b'],p))
    print(sorted(det,reverse=True)[:12])
    print('Corridor closed: QC->NY',path('QC','NY'),'without CH',path('QC','NY',ban=('CH',)))
    print('No native lands:',path('QC','NY',ban=('CH','HA')))
    print('PE->FO without Forbes',path('PE','FO',cut=('Forbes Road',)),'CB->KY',path('CB','KY'),'no gap',path('CB','KY',cut=('Cumberland Gap',)))
