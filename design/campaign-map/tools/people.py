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
EST={'Quebec':(38000,150),'Trois-Rivières':(9000,20),'Montreal':(36000,200),'Fort St. Johns':(6000,20),'St. Augustine':(2000,1200),'New Smyrna':(700,200),
 'Pensacola':(1500,500),'Mobile':(1200,700),'Natchez':(1000,400),'New Orleans':(6500,7500),'Natchitoches':(900,600),'Boonesborough':(150,10),'Harrodsburg':(150,10),'Niagara':(200,0),
 'Halifax':(7000,300),'Louisbourg':(1500,0),'Annapolis Royal':(5000,150),'Charlottetown':(1200,0),'Fort Cumberland':(4300,50),'St. John’s':(6500,20),'Placentia':(2500,0),'Twillingate':(2500,0),
 'Bermuda':(5600,5000),'Nassau':(2000,2200),'Kingston, Jamaica':(10500,150000),'Montego Bay':(5000,72000),'Barbados':(17000,87000),'Antigua':(2600,47000),'St. Kitts':(3200,44000),'Grenada':(1700,42000),'St. Vincent':(1500,12000),'Dominica':(3500,18500),
 'Martinique':(14500,71000),'Guadeloupe':(14000,80000),'St. Lucia':(2800,13000),'Cap-Français':(17000,115000),'Port-au-Prince':(13000,95000),'Les Cayes':(8000,40000),
 'Santo Domingo':(50000,9000),'La Vega':(40000,4000),'Havana':(60000,28000),'Santa Clara':(28000,5000),'Santiago de Cuba':(20000,7000),'Puerto Príncipe':(20000,4000),'San Juan':(38000,4500),'Ponce':(35000,3500),'St. Croix':(2800,22000),'St. Eustatius':(3000,3500)}
# Islands: Jamaica and Barbados are the middle of the 1770 and 1780 estimates by John McCusker. Cuba adds up to about the 1774 census. The rest are guesses from general knowledge.
# "Black people" above counts those enslaved, plus the 3% taken off below. Free people of colour are with the free people.
NATIVE={'Onondaga':9000,'Coshocton':3000,'Chillicothe':3500,'Chota':8000,'Keowee':4000,'Coweta':8000,'Little Tallassee':7000} # rough sizes
# people inside the town itself. The first five are from the same source; the rest are guesses.
TOWN={'Philadelphia':38000,'New York':25000,'Boston':16000,'Charleston':12000,'Newport':11000,
 'Quebec':8000,'Montreal':7000,'Baltimore':6000,'Norfolk':6000,'Portsmouth':4600,'Albany':3500,'New Orleans':3500,'New Haven':3500,'Lancaster':3300,'Hartford':3000,'Savannah':3000,'Annapolis':3000,
 'Williamsburg':2000,'Worcester':1900,'Falmouth':1900,'Schenectady':1900,'Trenton':1000,'New Brunswick':1200,'Reading':1500,'Kingston':1300,'New Bern':1500,'Wilmington':1000,'St. Augustine':1500,'Pensacola':1500,'Salisbury':1000,'Trois-Rivières':1200,'Fort Cumberland':300,'Halifax':3000,'Louisbourg':300,'Annapolis Royal':700,'Charlottetown':300,'St. John’s':2000,'Placentia':600,'Twillingate':400,'Bermuda':1500,'Nassau':1500,'Kingston, Jamaica':14000,'Montego Bay':1500,'Barbados':12000,'Antigua':4000,'St. Kitts':3000,'Grenada':2500,'St. Vincent':800,'Dominica':1000,
 'Martinique':15000,'Guadeloupe':5000,'St. Lucia':1000,'Cap-Français':13000,'Port-au-Prince':5000,'Les Cayes':3000,'Santo Domingo':7500,'La Vega':1500,'Havana':40000,'Santa Clara':4000,'Santiago de Cuba':8000,'Puerto Príncipe':6500,'San Juan':5000,'Ponce':1500,'St. Croix':3000,'St. Eustatius':4000}
UPPER=.05;HELD=.97 # share of free people who are upper class, and of Black people who were enslaved
def people(n):
    if n in NATIVE:return dict(pop=[0,NATIVE[n],0],tn=NATIVE[n]//8)
    if n in SHARE:w=sum(S[c][0]*a for c,a,_ in SHARE[n]);k=sum(S[c][1]*b for c,_,b in SHARE[n])
    elif n in EST:w,k=EST[n]
    else:return None
    f=w+k*(1-HELD);r=dict(pop=[round(f*UPPER),round(f*(1-UPPER)),round(k*HELD)])
    r['tn']=min(TOWN.get(n,300 if n in('Ticonderoga','Crown Point','Fort Pitt','Wheeling','Natchez','Ninety Six','Boonesborough','Harrodsburg','Niagara','Fort St. Johns') else 800),sum(r['pop']))
    return r
# Culture, in percent: American, British (loyal to the Crown), French, Spanish. All guesses. Historians have no agreed split by town.
CUL={'Boston':(88,12),'Worcester':(94,6),'Portsmouth':(85,15),'Falmouth':(84,16),'Newport':(74,26),'Hartford':(92,8),'New Haven':(84,16),'Bennington':(84,16),'Ticonderoga':(75,25),'Crown Point':(72,28),
 'Albany':(70,30),'Saratoga':(68,32),'Schenectady':(66,34),'New York':(50,50),'Kingston':(76,24),'White Plains':(55,45),'Trenton':(80,20),'New Brunswick':(68,32),'Morristown':(86,14),
 'Philadelphia':(68,32),'Lancaster':(78,22),'Reading':(82,18),'Fort Pitt':(80,20),'Wheeling':(84,16),'Baltimore':(85,15),'Annapolis':(76,24),'Williamsburg':(86,14),'Norfolk':(60,40),'Staunton':(90,10),'Winchester':(88,12),
 'New Bern':(72,28),'Edenton':(80,20),'Wilmington':(60,40),'Salisbury':(62,38),'Charleston':(74,26),'Georgetown':(80,20),'Beaufort':(66,34),'Camden':(58,42),'Ninety Six':(52,48),'Savannah':(55,45),'Sunbury':(78,22),'Augusta':(58,42),
 'Quebec':(0,8,92),'Trois-Rivières':(0,3,97),'Montreal':(0,7,93),'Fort St. Johns':(0,10,90),'St. Augustine':(0,80,0,20),'New Smyrna':(0,30,0,70),'Pensacola':(0,75,15,10),'Mobile':(0,40,58,2),'Natchez':(5,90,5,0),
 'New Orleans':(0,5,75,20),'Natchitoches':(0,0,80,20),'Boonesborough':(88,12),'Harrodsburg':(88,12),'Niagara':(0,100),
 'Halifax':(25,75),'Louisbourg':(0,60,40),'Annapolis Royal':(48,47,5),'Charlottetown':(0,60,40),'Fort Cumberland':(50,30,20),'St. John’s':(0,100),'Placentia':(0,95,5),'Twillingate':(0,100),'Bermuda':(30,70),'Nassau':(15,85),'Kingston, Jamaica':(5,95),'Montego Bay':(5,95),'Barbados':(5,95),'Antigua':(5,95),'St. Kitts':(5,95),
 'Grenada':(0,45,55),'St. Vincent':(0,55,45),'Dominica':(0,40,60),'Martinique':(0,2,98),'Guadeloupe':(0,2,98),'St. Lucia':(0,3,97),'Cap-Français':(0,0,100),'Port-au-Prince':(0,0,100),'Les Cayes':(0,0,100),'Santo Domingo':(0,0,2,98),'La Vega':(0,0,2,98),'Havana':(0,0,0,100),'Santa Clara':(0,0,0,100),'Santiago de Cuba':(0,0,0,100),'Puerto Príncipe':(0,0,0,100),
 'San Juan':(0,0,0,100),'Ponce':(0,0,0,100),'St. Croix':(0,55,0,0,15,30),'St. Eustatius':(5,30,5,0,60)}
def culture(n):return {k:v/100 for k,v in zip(('US','GB','FR','SP','NL','DK'),CUL.get(n,())) if v}
def check():
    assert all(sum(v)==100 for v in CUL.values()) and set(CUL)==set(SHARE)|set(EST)
    for c in S:
        for i in(1,2):
            t=sum(x[i] for v in SHARE.values() for x in v if x[0]==c);assert abs(t-1)<.011,(c,i,t)
if __name__=='__main__':
    check();print(sum(sum(people(n)['pop']) for n in SHARE),sum(a+b for a,b in S.values()))
    for n in list(SHARE)+list(EST):print(n,people(n))
