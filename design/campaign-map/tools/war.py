import random,math,json,sys
from collections import Counter,defaultdict
from model import *
NAT={'HA','LE','SH','CK','MU'};OUT=NAT|{'SP'}
GBH={'QC','MT','EF','WF'}
COL=[k for k in R1 if k not in NAT|GBH|{'SP','KY'}]
KEY=['NE','CT','NY','UH','PE','CB','SC']
REC={'NE':3,'CT':2.2,'CH':.4,'UH':.9,'NY':1.0,'NJ':1,'PE':2.6,'CB':2.6,'VB':1.4,'FO':.3,'NC':1.1,'CC':1.1,'SC':1.0,'GA':.3}
AS,AW=adj(ban=OUT),adj(win=True,ban=OUT)
PORT=set(Z)&set(COL)|{'QC','EF'}
class A:
    def __init__(s,side,at,n,role): s.s=side;s.at=at;s.n=n;s.role=role;s.to=None;s.left=0
def war(gbs,uss,seed,turnd=14,need=5,hold=26,garr=3.0,rec=.058,end=None,log=None):
    r=random.Random(seed);own={k:'US' for k in COL};own.update({k:'GB' for k in GBH});G=defaultdict(float);G['QC']=2;G['MT']=2;G['EF']=1
    ar=[A('GB','NY',9.3,'main'),A('GB','MT',8,'north'),A('GB','SEA',2.5,'south'),A('US','NY',19,'main'),A('US','CH',5,'north'),A('US','SC',4,'south')]
    south=next(a for a in ar if a.role=='south' and a.s=='GB');south.to='NY';south.left=20
    held=0;fr=False;will=100.;t=0;big=0;fought=Counter();taken=Counter();Tm=int(365/turnd)
    end=end or int(7.3*Tm)
    beach=True
    PLAN={'corridor':['NY','UH','CT','NE','NJ','PE','CB'],'ports':['NY','PE','CT','SC','NJ','NE','CB'],'south':['NY','SC','GA','CC','NC','CB','CT']}[gbs]
    def us(): return [a for a in ar if a.s=='US' and a.n>.3]
    def gb(): return [a for a in ar if a.s=='GB' and a.n>.3]
    while t<end:
        t+=1;yr=(t*turnd+184)/365;m=int(((t*turnd+184)%365)/30.4);W=m in(11,0,1,2)
        # upkeep
        for k in COL:
            if own[k]=='US':
                q=REC[k]*turnd/14*rec
                n=[a for a in us()]
                if n: min(n,key=lambda a:(path(a.at if a.at in AS else 'NY',k,ban=OUT)[0] or 999)).n+=q
                else: ar.append(A('US',k,q+1,'main'))
        for a in ar:
            a.n*=1-(.036 if a.s=='US' else .006)*(1.5 if W else 1)*turnd/14
            if a.s=='GB' and a.at in COL and a.at not in PORT and a.at not in('UH',):a.n*=.985
        if m==0 and (t*turnd+184)%365<31+turnd and a and t>3:
            for a in us():a.n*=.78                      # enlistments end
        for a in gb():
            if a.role=='north' and m==5 and (t*turnd+184)%365<152+turnd+1 and t>10:a.n+=1.5
            if a.role=='main' and t==3:a.n+=22
            if a.role=='main' and m==5 and (t*turnd+184)%365<152+turnd+1 and t>10:a.n+=4 if fr else 7
        if not fr and (big or yr>1.95) and sum(a.n for a in us())>8 and r.random()<(.12 if big else .05)*turnd/14:
            fr=True;will-=8;x=A('US','CT' if own['CT']=='US' else 'NE',5,'french');ar.append(x)
        for r0 in('main','north'):
            if m==5 and (t*turnd+184)%365<152+turnd+1 and not any(a.role==r0 for a in gb()):ar.append(A('GB','NY' if r0=='main' and own['NY']=='GB' else 'QC' if r0=='main' else 'MT',4 if r0=='north' else 6,r0))
        # move
        def go(a,dst,seaok=False):
            if dst==a.at:return
            ad=(AW if W else AS)
            d,p=path(a.at,dst,win=W,ban=OUT) if a.at in ad else (None,None)
            hop=p[1] if p else None;c=None
            if hop:c=next(q[1] for q in sorted(ad[a.at],key=lambda q:q[1]) if q[0]==hop)
            if seaok and dst in PORT and (a.at in PORT) and not(W and dst=='QC') and (d is None or sea(a.at,dst)<d) and not(fr and r.random()<.2):hop,c=dst,sea(a.at,dst)
            if hop is None:return
            a.to=hop;a.left=c
        for a in gb():
            if a.to or a.at=='SEA':continue
            if a.role=='north':
                if W:continue
                tgt=next((x for x in ['CH','UH','NY'] if own[x]!='GB'),None)
                if gbs!='corridor' and own['CH']=='GB':tgt=None
                if tgt:go(a,tgt)
            else:
                if W and r.random()<.7:continue
                foe=[b for b in us() if b.at==a.at]
                if foe or (own.get(a.at)=='US'):continue
                tl=[x for x in PLAN if own[x]!='GB'];
                if a.role=='south' and gbs!='corridor':tl=[x for x in ['SC','GA','CC'] if own[x]!='GB'] or tl
                lim=5 if a.role=='south' else 8
                nearus=sum(b.n for b in us() if b.at in AS and any(q[0]==a.at for q in AS[b.at]))
                if a.role=='main' and nearus>a.n*1.1 and r.random()<.6:continue
                if tl and a.n>lim:go(a,tl[0],True)
        for a in us():
            if a.to:continue
            thr=[b for b in gb() if b.at in COL]
            if not thr: 
                continue
            if a.role=='north' and own['UH']=='US' and a.at in('CH','UH','NE'):
                if own['CH']!='US':go(a,'UH');
                continue
            tgtb=min(thr,key=lambda b:(path(a.at,b.at,ban=OUT)[0] or 999))
            near=sum(b.n for b in gb() if b.at==tgtb.at)+G[tgtb.at];ratio=a.n/max(near*1.25,.1)
            lone=[k for k in COL if own[k]=='GB' and not any(b.at==k for b in gb()) and G[k]*1.45<a.n and a.at in AS and any(q[0]==k for q in AS[a.at])]
            if lone:go(a,lone[0])
            elif uss=='fight' and ratio>.75 or uss=='avoid' and ratio>1.35:go(a,tgtb.at)
        # arrive
        for a in list(ar):
            if a.to:
                a.left-=turnd
                if a.left<=0:
                    a.at,a.to=a.to,None
        for k in COL:
            g=[a for a in gb() if a.at==k and not a.to];u=[a for a in us() if a.at==k and not a.to]
            gn=sum(a.n for a in g)+(G[k] if own[k]=='GB' else 0);un=sum(a.n for a in u)
            if own[k]=='US' and g and not u:
                own[k]='GB';taken[k]+=1;fought[k]+=1
            elif g and u or (own[k]=='GB' and u and G[k]>0):
                if uss=='avoid' and gn*1.25>un*.95 and r.random()<.7 and own[k]=='US':
                    esc=[q[0] for q in AS[k] if own.get(q[0])=='US']
                    if esc:
                        for a in u:a.at=esc[0] if len(esc)==1 else r.choice(esc)
                        own[k]='GB';taken[k]+=1;fought[k]+=1;continue
                fought[k]+=1
                P=gn*1.25*(1.15 if own[k]=='GB' else 1)*r.lognormvariate(0,.22);Q=un*(1+min(.2,.05*yr))*(1.15 if own[k]=='US' else 1)*r.lognormvariate(0,.22)
                lo,wi=(u,g) if P>Q else (g,u);f=min(1.,max(P,Q)/max(min(P,Q),.1)/2)
                for a in lo:a.n*=1-.14-.16*f
                for a in wi:a.n*=.93
                if G[k]:G[k]*=.93 if P>Q else 0
                if P<=Q:
                    l=.25*gn;will-=l*.9
                    if gn>4:big+=1
                    nat=[q[0] for q in AS[k] if own.get(q[0])=='GB']
                    for a in g:
                        if k in PORT and not fr:a.at='NY' if own['NY']=='GB' and k!='NY' else a.at
                        elif nat:a.at=nat[0]
                        elif k in PORT:pass
                        else:will-=a.n*2;a.n=0;big+=2
                    if own[k]=='GB' and (g==[] or all(a.at!=k for a in g)):own[k]='US';G[k]=0
                else:
                    will-=.07*gn*.9
                    esc=[q[0] for q in AS[k] if own.get(q[0])=='US']
                    for a in u:
                        if esc:a.at=r.choice(esc)
                        else:a.n*=.3
                    if own[k]=='US' and g:own[k]='GB';taken[k]+=1
            if own[k]=='GB':
                g=[a for a in gb() if a.at==k and not a.to]
                if g and G[k]<garr and g[0].n>garr+3:x=garr-G[k];g[0].n-=x;G[k]+=x
                G[k]*=1-.012*turnd/14
                if not g and G[k]<.4*garr and r.random()<.35 or G[k]<.3:own[k]='US';G[k]=0
        will-=.42*turnd/14*(1.25 if fr else 1)
        kh=sum(own[k]=='GB' for k in KEY);held=held+1 if kh>=need else 0
        un=sum(a.n for a in us())
        if log is not None:log.append((round(t*turnd/365,2),kh,round(un,1),round(will),''.join(k+' ' for k in COL if own[k]=='GB'),[(a.role[0],a.at,round(a.n,1),a.to) for a in gb()],[(a.at,round(a.n,1),a.to) for a in us()]))
        if un<3 and t>4:return 'GB army',t*turnd/365,fought,taken
        if held>=hold*14/turnd:return 'GB hold',t*turnd/365,fought,taken
        if will<=0:return 'US will',t*turnd/365,fought,taken
    return 'US end',t*turnd/365,fought,taken
if __name__=='__main__':
    N=int(sys.argv[1]) if len(sys.argv)>1 else 300
    for need,hold in[(3,26),(4,13),(4,26)]:
        print('RULE need',need,'of 7 for',hold,'turns')
        for g in('corridor','ports','south'):
            for u in('fight','avoid'):
                c=Counter();ti=0
                for s in range(N):
                    o,y,_,_=war(g,u,s,need=need,hold=hold);c[o]+=1;ti+=y
                print(f"  {g:9}{u:6} GB {100*(c['GB army']+c['GB hold'])/N:5.1f}%  yrs {ti/N:.1f}",dict(c))
