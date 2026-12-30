from war import *
N=500;out={'n':N,'rows':[],'month':[]}
F=Counter();tot=0
for td,key in((14,'rows'),(28,'month')):
  for g in('corridor','ports','south'):
    for u in('fight','avoid'):
        c=0;y=0
        for s in range(N):
            o,yy,f,t=war(g,u,1000+s,turnd=td,need=4,hold=26);c+=o.startswith('GB');y+=yy
            if td==14:
                tot+=1
                for k in f:F[k]+=1
        out[key].append([g,u,round(100*c/N),round(y/N,1)])
out['use']=sorted([[k,round(100*F[k]/tot)] for k in COL],key=lambda x:-x[1])
for td in(14,28,7):
    c=Counter(min(6,math.ceil(l['d']/td-.15)) for l in LK);out['t%d'%td]=dict(sorted(c.items()))
def need(x):return x
out['links']=LK;out['sea']=SEA
json.dump(out,open('results.json','w'),ensure_ascii=False)
print({k:v for k,v in out.items() if k!='links'})
# native starts
for k in['HA','LE','SH','CK','MU','SP','KY']:print(k,[(l['b'] if l['a']==k else l['a'],l['n'],l['d']) for l in LK if k in(l['a'],l['b'])])
for a,b in[('NE','GA'),('NY','SC'),('PE','FO'),('MT','NY'),('CB','KY')]:
    print(a,b,'summer',path(a,b),'winter',path(a,b,win=True),'avoid native',path(a,b,ban=NAT)[0], 'sea',sea(a,b) if a in Z and b in Z else None)
