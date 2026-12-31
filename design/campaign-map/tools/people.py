"""Starting people for every settlement, July 1776.
Colony totals (white, Black) are 1775 estimates from encyclopedia.com, "Populations of Great Britain and America".
Everything marked EST is a guess from general knowledge, and so is how a colony is shared between its settlements."""
S=dict(CT=(198076,5279),DE=(39550,2157),GA=(14981,12484),ME=(45625,471),MD=(134844,65856),MA=(276125,4595),NH=(80644,656),NJ=(125781,9032),
 NY=(163560,22656),NC=(149930,81780),PA=(275397,6769),RI=(56366,3796),SC=(57652,88334),VT=(17331,53),VA=(304807,220435))
# settlement: [(colony, share of white people, share of Black people)]
SHARE={'Boston':[('MA',.68,.8)],'Worcester':[('MA',.32,.2)],'Portsmouth':[('NH',1,1)],'Falmouth':[('ME',1,1)],
 'Newport':[('RI',1,1)],'Hartford':[('CT',.55,.5)],'New Haven':[('CT',.45,.5)],
 'Bennington':[('VT',.8,1)],'Ticonderoga':[('VT',.1,0)],'Crown Point':[('VT',.1,0)],
 'Albany':[('NY',.13,.12)],'Saratoga':[('NY',.05,.03)],'Schenectady':[('NY',.07,.05)],'New York':[('NY',.40,.5)],'Kingston':[('NY',.18,.15)],'White Plains':[('NY',.17,.15)],
 'Trenton':[('NJ',.42,.35)],'New Brunswick':[('NJ',.33,.45)],'Morristown':[('NJ',.25,.2)],
 'Philadelphia':[('PA',.42,.55),('DE',1,1)],'Lancaster':[('PA',.30,.28)],'Reading':[('PA',.20,.12)],'Fort Pitt':[('PA',.06,.04),('VA',.01,.001)],'Wheeling':[('PA',.02,.01),('VA',.01,.001)],
 'Baltimore':[('MD',.5,.35)],'Annapolis':[('MD',.5,.65)],'Williamsburg':[('VA',.48,.68)],'Norfolk':[('VA',.2,.24)],'Staunton':[('VA',.14,.03)],'Winchester':[('VA',.16,.048)],
 'New Bern':[('NC',.24,.3)],'Edenton':[('NC',.24,.32)],'Wilmington':[('NC',.14,.25)],'Salisbury':[('NC',.38,.13)],
 'Charleston':[('SC',.27,.6)],'Georgetown':[('SC',.09,.17)],'Beaufort':[('SC',.07,.13)],'Camden':[('SC',.27,.07)],'Ninety Six':[('SC',.3,.03)],
 'Savannah':[('GA',.45,.62)],'Sunbury':[('GA',.15,.26)],'Augusta':[('GA',.4,.12)]}
EST={'Quebec':(38000,150),'Trois-Rivières':(9000,20),'Montreal':(36000,200),'St. Johns':(6000,20),'St. Augustine':(2000,1200),'New Smyrna':(700,200),
 'Pensacola':(1500,500),'Mobile':(1200,700),'Natchez':(1000,400),'New Orleans':(6500,7500),'Natchitoches':(900,600),'Boonesborough':(150,10),'Harrodsburg':(150,10),'Niagara':(200,0)}
NATIVE={'Onondaga':9000,'Coshocton':3000,'Chillicothe':3500,'Chota':8000,'Keowee':4000,'Coweta':8000,'Little Tallassee':7000} # rough sizes
# people inside the town itself. The first five are from the same source; the rest are guesses.
TOWN={'Philadelphia':38000,'New York':25000,'Boston':16000,'Charleston':12000,'Newport':11000,
 'Quebec':8000,'Montreal':7000,'Baltimore':6000,'Norfolk':6000,'Portsmouth':4600,'Albany':3500,'New Orleans':3500,'New Haven':3500,'Lancaster':3300,'Hartford':3000,'Savannah':3000,'Annapolis':3000,
 'Williamsburg':2000,'Worcester':1900,'Falmouth':1900,'Schenectady':1900,'Trenton':1000,'New Brunswick':1200,'Reading':1500,'Kingston':1300,'New Bern':1500,'Wilmington':1000,'St. Augustine':1500,'Trois-Rivières':1200}
UPPER=.05;HELD=.97 # share of free people who are upper class, and of Black people who were enslaved
def people(n):
    if n in NATIVE:return dict(pop=[0,NATIVE[n],0],tn=NATIVE[n]//8)
    if n in SHARE:w=sum(S[c][0]*a for c,a,_ in SHARE[n]);k=sum(S[c][1]*b for c,_,b in SHARE[n])
    elif n in EST:w,k=EST[n]
    else:return None
    f=w+k*(1-HELD);r=dict(pop=[round(f*UPPER),round(f*(1-UPPER)),round(k*HELD)])
    r['tn']=min(TOWN.get(n,300 if n in('Ticonderoga','Crown Point','Fort Pitt','Wheeling','Natchez','Ninety Six','Boonesborough','Harrodsburg','Niagara','St. Johns') else 800),sum(r['pop']))
    return r
def check():
    for c in S:
        for i in(1,2):
            t=sum(x[i] for v in SHARE.values() for x in v if x[0]==c);assert abs(t-1)<.011,(c,i,t)
if __name__=='__main__':
    check();print(sum(sum(people(n)['pop']) for n in SHARE),sum(a+b for a,b in S.values()))
    for n in list(SHARE)+list(EST):print(n,people(n))
